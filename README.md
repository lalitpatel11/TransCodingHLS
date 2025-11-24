# TransHSL - HLS Video Transcoding Pipeline

A comprehensive Node.js tool for transcoding videos to HLS format with multiple resolutions, thumbnail generation, preview creation, and automatic upload to Bunny Storage.

## Features

✅ **Multiple Output Formats**: 240p, 360p, 480p, 720p, 1080p  
✅ **Adaptive HLS Playlist**: Master playlist (master.m3u8) with all variants  
✅ **Thumbnail Generation**: 1 thumbnail every 10 seconds (configurable)  
✅ **Preview/Trailer**: Auto-generated 15-second preview from video middle  
✅ **Bunny Storage Upload**: Automatic upload to Bunny CDN  
✅ **Hardware Acceleration**: Uses VideoToolbox on macOS for faster encoding  
✅ **Parallel Processing**: All variants processed simultaneously  

## Installation

1. Install dependencies:
```bash
npm install
```

2. (Optional) Configure Bunny Storage by creating a `.env` file:
```bash
BUNNY_STORAGE_ZONE=your-zone-name
BUNNY_STORAGE_API_KEY=your-api-key-here
BUNNY_STORAGE_HOSTNAME=storage.bunnycdn.com
BUNNY_STORAGE_PATH=https://yourzone.b-cdn.net
```

## Usage

### Basic Usage
```bash
npm run transcode
# or
node index.js my-video.mp4
```

### With Video ID
```bash
node index.js my-video.mp4 video123
```

### Custom Script
```bash
npm run transcode
```

## Output Structure

### Local Files
```
hls/
  ├── 240p.m3u8
  ├── 240p0.ts, 240p1.ts, ...
  ├── 360p.m3u8
  ├── 360p0.ts, 360p1.ts, ...
  ├── 480p.m3u8
  ├── 480p0.ts, 480p1.ts, ...
  ├── 720p.m3u8
  ├── 720p0.ts, 720p1.ts, ...
  ├── 1080p.m3u8
  ├── 1080p0.ts, 1080p1.ts, ...
  └── master.m3u8

thumbnails/
  ├── thumb_0000.jpg
  ├── thumb_0001.jpg
  └── ...

previews/
  └── {videoId}_preview.mp4
```

### Bunny Storage Structure (if configured)
```
processed/{videoId}/
  ├── 240p/
  │   ├── 240p.m3u8
  │   └── *.ts files
  ├── 360p/
  ├── 480p/
  ├── 720p/
  ├── 1080p/
  └── master.m3u8

thumbnails/{videoId}/
  └── *.jpg files

previews/{videoId}/
  └── {videoId}_preview.mp4
```

## Configuration

### Thumbnail Interval
Edit `THUMBNAIL_INTERVAL` in `index.js` (default: 10 seconds)

### Preview Duration
Edit `PREVIEW_DURATION` in `index.js` (default: 15 seconds)

### Preview Start Position
Edit `PREVIEW_START_OFFSET` in `index.js` (default: 0.1 = 10% from start)

### Video Quality/Bitrates
Edit the `variants` array in `index.js` to customize resolutions and bitrates.

## Requirements

- Node.js 14+
- FFmpeg installed and available in PATH
- (Optional) Bunny Storage account for cloud uploads

## Performance

- **Hardware Acceleration**: 5-10x faster on macOS with VideoToolbox
- **Parallel Processing**: All variants processed simultaneously
- **Fast Presets**: Uses `veryfast` preset for optimal speed/quality balance

## License

ISC

