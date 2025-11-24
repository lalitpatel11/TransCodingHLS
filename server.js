const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const url = require('url');

// Load environment variables from .env file if dotenv is available
try {
  require('dotenv').config();
} catch (e) {
  // dotenv not installed, skip
}

const PORT = 3000;
const ROOT_DIR = __dirname;

// BunnyCDN Configuration
const BUNNY_STORAGE_PATH = process.env.BUNNY_STORAGE_PATH || 'https://plus-tv-storage-dev.b-cdn.net';

// MIME types
const mimeTypes = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.m3u8': 'application/vnd.apple.mpegurl',
    '.ts': 'video/mp2t',
    '.mp4': 'video/mp4'
};

// Proxy function to fetch from BunnyCDN with CORS headers
function proxyBunnyCDN(req, res, targetUrl, proxyPath) {
    const parsedTarget = url.parse(targetUrl);
    const isHttps = parsedTarget.protocol === 'https:';
    const httpModule = isHttps ? https : http;
    
    const options = {
        hostname: parsedTarget.hostname,
        port: parsedTarget.port || (isHttps ? 443 : 80),
        path: parsedTarget.path,
        method: 'GET',
        headers: {
            'User-Agent': 'Mozilla/5.0'
        }
    };
    
    const proxyReq = httpModule.request(options, (proxyRes) => {
        let dataChunks = [];
        
        proxyRes.on('data', (chunk) => {
            dataChunks.push(chunk);
        });
        
        proxyRes.on('end', () => {
            let content = Buffer.concat(dataChunks);
            const contentType = proxyRes.headers['content-type'] || 'application/octet-stream';
            
            // Rewrite master playlist URLs to use correct paths
            if (contentType.includes('application/vnd.apple.mpegurl') || contentType.includes('mpegurl') || targetUrl.endsWith('.m3u8')) {
                let playlistContent = content.toString();
                
                // If this is a master playlist (contains #EXT-X-STREAM-INF)
                if (playlistContent.includes('#EXT-X-STREAM-INF')) {
                    // Extract base path (e.g., "processed/my-video" from "processed/my-video/master.m3u8")
                    const basePathMatch = proxyPath.match(/^(.+)\/[^\/]+\.m3u8$/);
                    if (basePathMatch) {
                        const basePath = basePathMatch[1]; // e.g., "processed/my-video"
                        
                        // Rewrite relative URLs like "240p.m3u8" to "/proxy/processed/my-video/240p/240p.m3u8"
                        // Also handle URLs that might already be partially resolved like "/proxy/processed/my-video/240p.m3u8"
                        const originalContent = playlistContent;
                        
                        // Pattern 1: Relative URLs like "240p.m3u8" (on their own line)
                        playlistContent = playlistContent.replace(/^([0-9]+p)\.m3u8$/gm, (match, variant) => {
                            const newUrl = `/proxy/${basePath}/${variant}/${variant}.m3u8`;
                            console.log(`   🔄 Rewriting relative: ${match} → ${newUrl}`);
                            return newUrl;
                        });
                        
                        // Pattern 2: Already resolved URLs like "/proxy/processed/my-video/240p.m3u8" (missing variant subdirectory)
                        const incorrectUrlPattern = new RegExp(`^/proxy/${basePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/([0-9]+p)\\.m3u8$`, 'gm');
                        playlistContent = playlistContent.replace(incorrectUrlPattern, (match, variant) => {
                            const newUrl = `/proxy/${basePath}/${variant}/${variant}.m3u8`;
                            console.log(`   🔄 Rewriting incorrect: ${match} → ${newUrl}`);
                            return newUrl;
                        });
                        
                        // Pattern 3: Absolute URLs from BunnyCDN that might be wrong (e.g., full CDN URLs)
                        // This handles cases where the master playlist already has absolute URLs
                        const bunnyUrlPattern = new RegExp(`https?://[^/]+/${basePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/([0-9]+p)\\.m3u8`, 'g');
                        playlistContent = playlistContent.replace(bunnyUrlPattern, (match, variant) => {
                            const newUrl = `/proxy/${basePath}/${variant}/${variant}.m3u8`;
                            console.log(`   🔄 Rewriting BunnyCDN URL: ${match} → ${newUrl}`);
                            return newUrl;
                        });
                        
                        if (playlistContent !== originalContent) {
                            content = Buffer.from(playlistContent);
                            console.log(`   ✅ Rewrote master playlist URLs`);
                        } else {
                            console.log(`   ⚠️  No URLs matched for rewriting in master playlist`);
                            console.log(`   📄 Playlist preview: ${playlistContent.substring(0, 200)}...`);
                        }
                    } else {
                        console.log(`   ⚠️  Could not extract base path from: ${proxyPath}`);
                    }
                }
                // If this is a variant playlist, rewrite segment URLs
                else {
                    // Extract variant path (e.g., "processed/my-video/240p" from "processed/my-video/240p/240p.m3u8")
                    const variantPathMatch = proxyPath.match(/^(.+\/([0-9]+p))\/[^\/]+\.m3u8$/);
                    if (variantPathMatch) {
                        const variantBasePath = variantPathMatch[1]; // e.g., "processed/my-video/240p"
                        const variant = variantPathMatch[2]; // e.g., "240p"
                        
                        // Rewrite segment URLs like "240p0.ts" to "/proxy/processed/my-video/240p/240p0.ts"
                        const originalContent = playlistContent;
                        playlistContent = playlistContent.replace(/^([0-9]+p\d+\.ts)$/gm, (match, segment) => {
                            const newUrl = `/proxy/${variantBasePath}/${segment}`;
                            return newUrl;
                        });
                        
                        if (playlistContent !== originalContent) {
                            content = Buffer.from(playlistContent);
                            console.log(`   ✅ Rewrote variant playlist segment URLs`);
                        }
                    }
                }
            }
            
            // Set CORS headers
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
            res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, X-Proxied-URL');
            
            // Add header showing the actual target URL being proxied
            res.setHeader('X-Proxied-URL', targetUrl);
            
            // Forward status code
            res.writeHead(proxyRes.statusCode, {
                'Content-Type': contentType,
                'Content-Length': content.length,
                'Cache-Control': 'no-cache, no-store, must-revalidate', // Prevent caching of playlists
                'Pragma': 'no-cache',
                'Expires': '0'
            });
            
            res.end(content);
        });
    });
    
    proxyReq.on('error', (err) => {
        console.error('Proxy error:', err);
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Proxy Error: ' + err.message);
    });
    
    proxyReq.end();
}

const server = http.createServer((req, res) => {
    const parsedUrl = url.parse(req.url, true);
    let pathname = parsedUrl.pathname;

    // Handle OPTIONS request for CORS preflight
    if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
        res.writeHead(200);
        res.end();
        return;
    }

    // Handle favicon requests (prevent 404 errors)
    if (pathname === '/favicon.ico') {
        res.writeHead(204, { 'Content-Type': 'image/x-icon' });
        res.end();
        return;
    }

    // Proxy route for BunnyCDN content
    if (pathname.startsWith('/proxy/')) {
        let proxyPath = pathname.replace('/proxy/', '');
        
        // Fix incorrectly formatted variant playlist URLs internally (no redirect to avoid loops)
        // Pattern: /proxy/processed/my-video/240p.m3u8 -> /proxy/processed/my-video/240p/240p.m3u8
        const variantPlaylistFix = proxyPath.match(/^(.+\/)([0-9]+p)\.m3u8$/);
        if (variantPlaylistFix) {
            const basePath = variantPlaylistFix[1]; // e.g., "processed/my-video/"
            const variant = variantPlaylistFix[2]; // e.g., "240p"
            const correctedPath = `${basePath}${variant}/${variant}.m3u8`;
            console.log(`   🔧 Fixing variant playlist URL: ${proxyPath} → ${correctedPath}`);
            proxyPath = correctedPath; // Use corrected path for proxying
        }
        
        const targetUrl = `${BUNNY_STORAGE_PATH}/${proxyPath}`;
        console.log(`🔄 Proxy Request: ${req.url}`);
        console.log(`   → Target URL: ${targetUrl}`);
        proxyBunnyCDN(req, res, targetUrl, proxyPath);
        return;
    }

    // Default to player.html
    if (pathname === '/') {
        pathname = '/player.html';
    }

    const filePath = path.join(ROOT_DIR, pathname);
    const ext = path.extname(filePath).toLowerCase();
    const contentType = mimeTypes[ext] || 'application/octet-stream';

    // Security: prevent directory traversal
    if (!filePath.startsWith(ROOT_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
    }

    fs.readFile(filePath, (err, data) => {
        if (err) {
            if (err.code === 'ENOENT') {
                res.writeHead(404, { 'Content-Type': 'text/html' });
                res.end('<h1>404 - File Not Found</h1>');
            } else {
                res.writeHead(500);
                res.end(`Server Error: ${err.code}`);
            }
        } else {
            let content = data;
            
            // Inject BunnyCDN URL into player.html if configured
            if (pathname === '/player.html' && BUNNY_STORAGE_PATH) {
                content = Buffer.from(
                    data.toString().replace(
                        "const BUNNY_CDN_BASE_URL = '';",
                        `const BUNNY_CDN_BASE_URL = '${BUNNY_STORAGE_PATH}';`
                    )
                );
            }
            
            // Set CORS headers for HLS
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
            
            res.writeHead(200, { 'Content-Type': contentType });
            res.end(content);
        }
    });
});

server.listen(PORT, () => {
    console.log(`\n🚀 Server running at http://localhost:${PORT}`);
    console.log(`📺 Open http://localhost:${PORT} to play your HLS video\n`);
});

