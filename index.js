const ffmpeg = require('fluent-ffmpeg');
const fs = require('fs');
const path = require('path');
const os = require('os');
const axios = require('axios');

// Load environment variables from .env file if dotenv is available
try {
  require('dotenv').config();
} catch (e) {
  // dotenv not installed, skip
}

// Configuration
const inputFile = process.argv[2] || 'input.mp4';
const videoId = process.argv[3] || path.basename(inputFile, path.extname(inputFile)); // Use filename as videoId if not provided
const outputFolder = './hls/';
const thumbnailsFolder = './thumbnails/';
const previewsFolder = './previews/';

// Bunny Storage Configuration (set via environment variables or .env file)
const BUNNY_STORAGE_ZONE = process.env.BUNNY_STORAGE_ZONE || '';
const BUNNY_STORAGE_API_KEY = process.env.BUNNY_STORAGE_API_KEY || process.env.BUNNY_API_KEY || '';
const BUNNY_STORAGE_HOSTNAME = process.env.BUNNY_STORAGE_HOSTNAME || 'storage.bunnycdn.com';
const BUNNY_STORAGE_PATH = process.env.BUNNY_STORAGE_PATH || ''; // e.g., 'https://yourzone.b-cdn.net'

// Resolution configurations - All formats
const variants = [
  { name: '240p',  width: 426,  height: 240,  bitrate: '400k'  },
  { name: '360p',  width: 640,  height: 360,  bitrate: '800k'  },
  { name: '480p',  width: 854,  height: 480,  bitrate: '1400k' },
  { name: '720p',  width: 1280, height: 720,  bitrate: '2500k' },
  { name: '1080p', width: 1920, height: 1080, bitrate: '5000k' }
];

// Thumbnail configuration
const THUMBNAIL_INTERVAL = 10; // Generate thumbnail every 10 seconds

// Preview configuration
const PREVIEW_DURATION = 15; // 15 seconds preview
const PREVIEW_START_OFFSET = 0.5; // Start from middle (50%) of video

// Detect hardware acceleration
function getHardwareEncoder() {
  const platform = os.platform();
  if (platform === 'darwin') {
    return 'h264_videotoolbox';
  }
  return null;
}

const threadCount = os.cpus().length;

// Get video duration
function getVideoDuration(inputFile) {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(inputFile, (err, metadata) => {
      if (err) reject(err);
      else resolve(metadata.format.duration);
    });
  });
}

// Transcode variant to HLS
function convertVariant(variant, useHardware = true) {
  return new Promise((resolve, reject) => {
    const startTime = Date.now();
    const hardwareEncoder = useHardware ? getHardwareEncoder() : null;
    
    console.log(`\n🚀 Starting ${variant.name}...`);
    if (hardwareEncoder) {
      console.log(`   Using hardware acceleration: ${hardwareEncoder}`);
    } else {
      console.log(`   Using software encoding with ${threadCount} threads`);
    }

    const outputOptions = [
      hardwareEncoder ? `-c:v ${hardwareEncoder}` : '-c:v libx264',
      hardwareEncoder ? '' : '-preset veryfast',
      hardwareEncoder ? '' : `-threads ${threadCount}`,
      hardwareEncoder ? '' : '-tune zerolatency',
      '-c:a aac',
      '-b:a 128k',
      '-f hls',
      '-hls_time 6',
      '-hls_playlist_type vod',
      '-movflags +faststart',
      '-pix_fmt yuv420p'
    ].filter(opt => opt !== '');

    const command = ffmpeg(inputFile)
      .size(`${variant.width}x${variant.height}`)
      .videoBitrate(variant.bitrate)
      .outputOptions(outputOptions)
      .output(`${outputFolder}${variant.name}.m3u8`)
      .on('start', (commandLine) => {
        console.log(`   Command: ${commandLine}`);
      })
      .on('progress', (progress) => {
        if (progress.percent) {
          process.stdout.write(`\r   ${variant.name}: ${Math.round(progress.percent)}% complete`);
        }
      })
      .on('end', () => {
        const duration = ((Date.now() - startTime) / 1000).toFixed(1);
        console.log(`\r   ✅ ${variant.name} completed in ${duration}s`);
        resolve(variant);
      })
      .on('error', (err) => {
        if (useHardware && hardwareEncoder && err.message.includes('videotoolbox')) {
          console.log(`\n   ⚠️  Hardware encoding failed, falling back to software encoding...`);
          convertVariant(variant, false).then(resolve).catch(reject);
        } else {
          console.error(`\n   ❌ Error processing ${variant.name}:`, err.message);
          reject(err);
        }
      });

    command.run();
  });
}

// Generate thumbnails
function generateThumbnails(videoDuration) {
  return new Promise((resolve, reject) => {
    console.log(`\n📸 Generating thumbnails (every ${THUMBNAIL_INTERVAL} seconds)...`);
    
    if (!fs.existsSync(thumbnailsFolder)) {
      fs.mkdirSync(thumbnailsFolder, { recursive: true });
    }

    const thumbnails = [];
    let currentTime = 0;
    let thumbnailIndex = 0;

    const generateNextThumbnail = () => {
      if (currentTime >= videoDuration) {
        console.log(`\r   ✅ Generated ${thumbnails.length} thumbnails`);
        resolve(thumbnails);
        return;
      }

      const outputPath = path.join(thumbnailsFolder, `thumb_${thumbnailIndex.toString().padStart(4, '0')}.jpg`);
      
      ffmpeg(inputFile)
        .seekInput(currentTime)
        .frames(1)
        .outputOptions(['-q:v 2']) // High quality JPEG
        .output(outputPath)
        .on('end', () => {
          thumbnails.push(outputPath);
          thumbnailIndex++;
          currentTime += THUMBNAIL_INTERVAL;
          process.stdout.write(`\r   Generated ${thumbnails.length} thumbnails...`);
          generateNextThumbnail();
        })
        .on('error', reject)
        .run();
    };

    generateNextThumbnail();
  });
}

// Generate preview/trailer
function generatePreview(videoDuration) {
  return new Promise((resolve, reject) => {
    console.log(`\n🎬 Generating preview (${PREVIEW_DURATION}s from middle)...`);
    
    if (!fs.existsSync(previewsFolder)) {
      fs.mkdirSync(previewsFolder, { recursive: true });
    }

    const startTime = videoDuration * PREVIEW_START_OFFSET;
    const outputPath = path.join(previewsFolder, `${videoId}_preview.mp4`);

    const hardwareEncoder = getHardwareEncoder();
    const outputOptions = [
      hardwareEncoder ? `-c:v ${hardwareEncoder}` : '-c:v libx264',
      hardwareEncoder ? '' : '-preset veryfast',
      hardwareEncoder ? '' : `-threads ${threadCount}`,
      '-c:a aac',
      '-b:a 128k',
      '-t', PREVIEW_DURATION.toString()
    ].filter(opt => opt !== '');

    ffmpeg(inputFile)
      .seekInput(startTime)
      .outputOptions(outputOptions)
      .output(outputPath)
      .on('start', (commandLine) => {
        console.log(`   Command: ${commandLine}`);
      })
      .on('end', () => {
        console.log(`   ✅ Preview generated: ${outputPath}`);
        resolve(outputPath);
      })
      .on('error', reject)
      .run();
  });
}

// Upload file to Bunny Storage
async function uploadToBunny(filePath, remotePath) {
  if (!BUNNY_STORAGE_ZONE || !BUNNY_STORAGE_API_KEY) {
    console.log(`   ⚠️  Skipping upload (Bunny Storage not configured)`);
    return null;
  }

  try {
    const fileStream = fs.createReadStream(filePath);
    const stats = fs.statSync(filePath);
    
    const url = `https://${BUNNY_STORAGE_HOSTNAME}/${BUNNY_STORAGE_ZONE}/${remotePath}`;
    
    const response = await axios.put(url, fileStream, {
      headers: {
        'AccessKey': BUNNY_STORAGE_API_KEY,
        'Content-Type': 'application/octet-stream',
        'Content-Length': stats.size
      },
      maxContentLength: Infinity,
      maxBodyLength: Infinity
    });

    return url;
  } catch (error) {
    console.error(`   ❌ Upload failed for ${filePath}:`, error.message);
    return null;
  }
}

// Upload directory recursively
async function uploadDirectoryToBunny(localDir, remoteBasePath) {
  if (!BUNNY_STORAGE_ZONE || !BUNNY_STORAGE_API_KEY) {
    console.log(`   ⚠️  Skipping upload (Bunny Storage not configured)`);
    return;
  }

  const files = fs.readdirSync(localDir, { withFileTypes: true });
  const uploadPromises = [];

  for (const file of files) {
    const localPath = path.join(localDir, file.name);
    const remotePath = path.join(remoteBasePath, file.name).replace(/\\/g, '/');

    if (file.isDirectory()) {
      await uploadDirectoryToBunny(localPath, remotePath);
    } else {
      uploadPromises.push(
        uploadToBunny(localPath, remotePath).then(url => {
          if (url) console.log(`   ✅ Uploaded: ${remotePath}`);
        })
      );
    }
  }

  await Promise.all(uploadPromises);
}

// Main processing function
(async () => {
  if (!fs.existsSync(inputFile)) {
    console.error(`Error: Input file "${inputFile}" not found.`);
    console.log(`Usage: node index.js [input-video-file] [video-id]`);
    console.log(`Example: node index.js my-video.mp4 video123`);
    process.exit(1);
  }

  // Create output directories
  [outputFolder, thumbnailsFolder, previewsFolder].forEach(dir => {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  });

  const totalStartTime = Date.now();
  console.log(`\n📹 Processing: ${inputFile}`);
  console.log(`🆔 Video ID: ${videoId}`);
  console.log(`💻 CPU Cores: ${threadCount}`);
  console.log(`⚡ Mode: Parallel processing`);

  try {
    // Get video duration
    console.log(`\n⏱️  Analyzing video...`);
    const videoDuration = await getVideoDuration(inputFile);
    console.log(`   Duration: ${Math.round(videoDuration)}s`);

    // Step 1: Transcode all variants in parallel
    console.log(`\n📺 Step 1/4: Transcoding ${variants.length} variants...`);
    const results = await Promise.all(variants.map(v => convertVariant(v)));

    // Step 2: Create master playlist
    console.log(`\n📋 Step 2/4: Creating master playlist...`);
    const master = variants.map(v => {
      return `#EXT-X-STREAM-INF:BANDWIDTH=${v.bitrate.replace('k','000')},RESOLUTION=${v.width}x${v.height}
${v.name}.m3u8`;
    }).join('\n');

    fs.writeFileSync(`${outputFolder}master.m3u8`, "#EXTM3U\n" + master);
    console.log(`   ✅ Master playlist created`);

    // Step 3: Generate thumbnails
    console.log(`\n📸 Step 3/4: Generating thumbnails...`);
    const thumbnails = await generateThumbnails(videoDuration);

    // Step 4: Generate preview
    console.log(`\n🎬 Step 4/4: Generating preview...`);
    const previewPath = await generatePreview(videoDuration);

    // Upload to Bunny Storage if configured
    if (BUNNY_STORAGE_ZONE && BUNNY_STORAGE_API_KEY) {
      console.log(`\n☁️  Uploading to Bunny Storage...`);
      
      // Upload HLS files for each variant
      for (const variant of variants) {
        console.log(`\n   Uploading ${variant.name}...`);
        // Upload .m3u8 playlist file
        const playlistFile = path.join(outputFolder, `${variant.name}.m3u8`);
        if (fs.existsSync(playlistFile)) {
          await uploadToBunny(playlistFile, `processed/${videoId}/${variant.name}/${variant.name}.m3u8`);
        }
        
        // Upload all .ts segment files for this variant
        const segmentFiles = fs.readdirSync(outputFolder)
          .filter(f => f.startsWith(variant.name) && f.endsWith('.ts'))
          .sort();
        
        for (const file of segmentFiles) {
          const localPath = path.join(outputFolder, file);
          const remotePath = `processed/${videoId}/${variant.name}/${file}`;
          await uploadToBunny(localPath, remotePath);
        }
        console.log(`   ✅ Uploaded ${segmentFiles.length + 1} files for ${variant.name}`);
      }

      // Upload master playlist
      console.log(`\n   Uploading master playlist...`);
      await uploadToBunny(
        path.join(outputFolder, 'master.m3u8'),
        `processed/${videoId}/master.m3u8`
      );

      // Upload thumbnails
      console.log(`\n   Uploading thumbnails...`);
      await uploadDirectoryToBunny(thumbnailsFolder, `thumbnails/${videoId}/`);

      // Upload preview
      console.log(`\n   Uploading preview...`);
      await uploadToBunny(previewPath, `previews/${videoId}/${path.basename(previewPath)}`);

      console.log(`\n   ✅ All files uploaded to Bunny Storage`);
    } else {
      console.log(`\n⚠️  Bunny Storage not configured. Set BUNNY_STORAGE_ZONE and BUNNY_STORAGE_API_KEY environment variables to enable uploads.`);
    }

    const totalDuration = ((Date.now() - totalStartTime) / 1000).toFixed(1);
    console.log(`\n🎉 All done! Total time: ${totalDuration}s`);
    console.log(`\n📁 Local files:`);
    console.log(`   HLS: ${path.resolve(outputFolder)}`);
    console.log(`   Thumbnails: ${path.resolve(thumbnailsFolder)}`);
    console.log(`   Preview: ${path.resolve(previewsFolder)}`);
    
    if (BUNNY_STORAGE_PATH) {
      console.log(`\n🌐 Bunny Storage URLs:`);
      console.log(`   Master: ${BUNNY_STORAGE_PATH}/processed/${videoId}/master.m3u8`);
      console.log(`   Thumbnails: ${BUNNY_STORAGE_PATH}/thumbnails/${videoId}/`);
      console.log(`   Preview: ${BUNNY_STORAGE_PATH}/previews/${videoId}/${path.basename(previewPath)}`);
    }

  } catch (error) {
    console.error('\n❌ Error during processing:', error.message);
    process.exit(1);
  }
})();


// https://hlsjs.video-dev.org/demo/?src=https%3A%2F%2Fplus-tv-storage-dev.b-cdn.net%2Ftranscoding-video%2F1763538155113_391717875%2Fmaster.m3u8&demoConfig=eyJlbmFibGVTdHJlYW1pbmciOnRydWUsImF1dG9SZWNvdmVyRXJyb3IiOnRydWUsInN0b3BPblN0YWxsIjpmYWxzZSwiZHVtcGZNUDQiOmZhbHNlLCJsZXZlbENhcHBpbmciOi0xLCJsaW1pdE1ldHJpY3MiOi0xfQ==