const axios = require('axios');
const fs = require('fs');
const path = require('path');

// Load environment variables from .env file
try {
  require('dotenv').config();
} catch (e) {
  console.error('⚠️  dotenv not available');
}

// Bunny Storage Configuration
const BUNNY_STORAGE_ZONE = process.env.BUNNY_STORAGE_ZONE || '';
const BUNNY_STORAGE_API_KEY = process.env.BUNNY_STORAGE_API_KEY || process.env.BUNNY_API_KEY || '';
const BUNNY_STORAGE_HOSTNAME = process.env.BUNNY_STORAGE_HOSTNAME || 'storage.bunnycdn.com';
const BUNNY_STORAGE_PATH = process.env.BUNNY_STORAGE_PATH || '';

console.log('\n🔍 Testing BunnyCDN Connection...\n');
console.log('Configuration:');
console.log(`  Storage Zone: ${BUNNY_STORAGE_ZONE || '❌ NOT SET'}`);
console.log(`  API Key: ${BUNNY_STORAGE_API_KEY ? '✅ SET (' + BUNNY_STORAGE_API_KEY.substring(0, 8) + '...)' : '❌ NOT SET'}`);
console.log(`  Hostname: ${BUNNY_STORAGE_HOSTNAME}`);
console.log(`  CDN Path: ${BUNNY_STORAGE_PATH || '❌ NOT SET'}\n`);

if (!BUNNY_STORAGE_ZONE || !BUNNY_STORAGE_API_KEY) {
  console.error('❌ Error: BUNNY_STORAGE_ZONE and BUNNY_STORAGE_API_KEY must be set in .env file');
  process.exit(1);
}

// Test 1: List storage zone (GET request to verify authentication)
async function testListStorage() {
  console.log('📋 Test 1: Listing storage zone...');
  try {
    const url = `https://${BUNNY_STORAGE_HOSTNAME}/${BUNNY_STORAGE_ZONE}/`;
    const response = await axios.get(url, {
      headers: {
        'AccessKey': BUNNY_STORAGE_API_KEY
      }
    });
    console.log('   ✅ Successfully connected to BunnyCDN Storage');
    console.log(`   Response status: ${response.status}`);
    return true;
  } catch (error) {
    if (error.response) {
      console.error(`   ❌ Failed: ${error.response.status} ${error.response.statusText}`);
      if (error.response.status === 401) {
        console.error('   ⚠️  Authentication failed - check your API key');
      } else if (error.response.status === 404) {
        console.error('   ⚠️  Storage zone not found - check your zone name');
      }
      console.error(`   Response: ${JSON.stringify(error.response.data, null, 2)}`);
    } else {
      console.error(`   ❌ Failed: ${error.message}`);
    }
    return false;
  }
}

// Test 2: Upload a small test file
async function testUpload() {
  console.log('\n📤 Test 2: Testing file upload...');
  
  // Create a small test file
  const testContent = `BunnyCDN Test File - ${new Date().toISOString()}`;
  const testFilePath = path.join(__dirname, 'bunny-test.txt');
  
  try {
    fs.writeFileSync(testFilePath, testContent);
    console.log(`   Created test file: ${testFilePath}`);
    
    const fileStream = fs.createReadStream(testFilePath);
    const stats = fs.statSync(testFilePath);
    const remotePath = `test/bunny-test-${Date.now()}.txt`;
    const url = `https://${BUNNY_STORAGE_HOSTNAME}/${BUNNY_STORAGE_ZONE}/${remotePath}`;
    
    console.log(`   Uploading to: ${remotePath}`);
    
    const response = await axios.put(url, fileStream, {
      headers: {
        'AccessKey': BUNNY_STORAGE_API_KEY,
        'Content-Type': 'text/plain',
        'Content-Length': stats.size
      }
    });
    
    console.log(`   ✅ Upload successful!`);
    console.log(`   Status: ${response.status}`);
    console.log(`   URL: ${url}`);
    
    // Clean up test file
    fs.unlinkSync(testFilePath);
    
    // Test downloading the file back
    console.log('\n📥 Test 3: Testing file download...');
    const downloadResponse = await axios.get(url, {
      headers: {
        'AccessKey': BUNNY_STORAGE_API_KEY
      }
    });
    
    if (downloadResponse.data === testContent) {
      console.log('   ✅ Download successful - file content matches!');
    } else {
      console.log('   ⚠️  Download successful but content mismatch');
    }
    
    // Clean up uploaded file
    console.log('\n🗑️  Cleaning up test file...');
    await axios.delete(url, {
      headers: {
        'AccessKey': BUNNY_STORAGE_API_KEY
      }
    });
    console.log('   ✅ Test file deleted');
    
    return true;
  } catch (error) {
    // Clean up local test file if it exists
    if (fs.existsSync(testFilePath)) {
      fs.unlinkSync(testFilePath);
    }
    
    if (error.response) {
      console.error(`   ❌ Upload failed: ${error.response.status} ${error.response.statusText}`);
      console.error(`   Response: ${JSON.stringify(error.response.data, null, 2)}`);
    } else {
      console.error(`   ❌ Upload failed: ${error.message}`);
    }
    return false;
  }
}

// Test 4: Verify CDN path if provided
async function testCDNPath() {
  if (!BUNNY_STORAGE_PATH) {
    console.log('\n⚠️  Test 4: CDN Path not configured (optional)');
    return true;
  }
  
  console.log('\n🌐 Test 4: Testing CDN path...');
  try {
    // Try to access a non-existent file to see if CDN is configured
    const testUrl = `${BUNNY_STORAGE_PATH}/test-${Date.now()}.txt`;
    const response = await axios.get(testUrl, { validateStatus: () => true });
    
    if (response.status === 404) {
      console.log(`   ✅ CDN path is accessible: ${BUNNY_STORAGE_PATH}`);
      console.log('   (404 is expected for non-existent files)');
    } else {
      console.log(`   ⚠️  Unexpected status: ${response.status}`);
    }
    return true;
  } catch (error) {
    console.error(`   ❌ CDN path test failed: ${error.message}`);
    return false;
  }
}

// Run all tests
(async () => {
  try {
    const test1 = await testListStorage();
    const test2 = await testUpload();
    const test3 = await testCDNPath();
    
    console.log('\n' + '='.repeat(50));
    if (test1 && test2 && test3) {
      console.log('✅ All tests passed! BunnyCDN is configured correctly.');
    } else {
      console.log('⚠️  Some tests failed. Please check your configuration.');
      process.exit(1);
    }
    console.log('='.repeat(50) + '\n');
  } catch (error) {
    console.error('\n❌ Test suite failed:', error.message);
    process.exit(1);
  }
})();

