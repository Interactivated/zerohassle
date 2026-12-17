# Building the Embeddable Widget

This guide explains how to build the ZeroHassle Chat Widget for distribution.

## Prerequisites

- Node.js 16+ installed
- npm or yarn package manager
- Access to this project's codebase

## Build Commands

### Build the Widget Bundle

To build the embeddable widget (separate from the main app):

```bash
BUILD_WIDGET=true npm run build
```

This will create:
- `dist/zerohassle-chat-widget.js` - Main widget bundle (IIFE format)
- `dist/zerohassle-chat-widget.css` - Widget styles

### Build Configuration

The build is configured in `vite.config.ts` with these settings:

```typescript
{
  build: {
    lib: {
      entry: 'src/widget-entry.tsx',
      name: 'ZeroHassleChat',
      formats: ['iife'],
      fileName: () => 'zerohassle-chat-widget.js',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
        assetFileNames: 'zerohassle-chat-widget.[ext]',
      },
    },
    cssCodeSplit: false,
  }
}
```

## Distribution

### Option 1: Host on Your Lovable App

After building:

1. **Quick Build (Recommended)**: Run the build script:
   ```bash
   chmod +x build-widget.sh
   ./build-widget.sh
   ```

2. **Manual Build**: Or copy the built files manually:
   ```bash
   cp -f dist/zerohassle-chat-widget.* public/live/
   ```

2. The files will be accessible at:
   - `https://your-lovable-app.com/zerohassle-chat-widget.js`
   - `https://your-lovable-app.com/zerohassle-chat-widget.css`

3. The loader script is already in `public/chat-widget-loader.js`

### Option 2: CDN Distribution (Recommended for Production)

Upload the built files to a CDN:

1. **Cloudflare CDN**:
   ```bash
   # Install wrangler CLI
   npm install -g wrangler
   
   # Upload files
   wrangler pages publish dist
   ```

2. **AWS CloudFront**:
   - Upload to S3 bucket
   - Configure CloudFront distribution
   - Set cache headers

3. **Bunny CDN**:
   - Upload via Bunny CDN dashboard
   - Configure pull zone

### CDN Configuration

Enable these optimizations:

- **Compression**: Enable Brotli and Gzip
- **Caching**: Set max-age to 1 year for versioned files
- **CORS**: Allow all origins (`Access-Control-Allow-Origin: *`)
- **Content-Type**: Ensure correct MIME types

## Versioning

To create versioned releases:

```bash
# Build widget
npm run build:widget

# Users can then load specific versions
# <script src="https://your-cdn.com/live/zerohassle-chat-widget.js"></script>
```

## Testing the Build

### Local Testing

1. Build the widget:
   ```bash
   npm run build:widget
   ```

2. Start a local server:
   ```bash
   npm run dev
   ```

3. Open `http://localhost:8080/demo.html` in your browser

### Production Testing

Test on a simple HTML page:

```html
<!DOCTYPE html>
<html>
<head>
  <title>Widget Test</title>
</head>
<body>
  <h1>Test Page</h1>
  
  <script 
    src="https://your-domain.com/chat-widget-loader.js"
    data-supabase-url="YOUR_SUPABASE_URL"
    data-supabase-key="YOUR_ANON_KEY"
    data-primary-color="#F58220"
    async
  ></script>
</body>
</html>
```

## Bundle Analysis

To analyze bundle size:

```bash
# Install analyzer
npm install --save-dev rollup-plugin-visualizer

# Build with analysis
BUILD_WIDGET=true npm run build

# View stats
open dist/stats.html
```

## Optimization Tips

### Reduce Bundle Size

1. **Tree Shaking**: Ensure you're only importing needed components
2. **Code Splitting**: Consider lazy loading large dependencies
3. **Minification**: Enabled by default in production builds
4. **Compression**: Use Brotli compression on CDN (better than Gzip)

### Improve Load Time

1. **Async Loading**: Always use `async` attribute on script tag
2. **Defer Non-Critical**: Load widget after main page content
3. **Preconnect**: Add DNS prefetch for your Supabase domain:
   ```html
   <link rel="dns-prefetch" href="https://your-project-ref.supabase.co">
   ```

## CI/CD Integration

### GitHub Actions Example

```yaml
name: Build Widget

on:
  push:
    tags:
      - 'v*'

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      
      - name: Setup Node.js
        uses: actions/setup-node@v3
        with:
          node-version: '18'
      
      - name: Install dependencies
        run: npm ci
      
      - name: Build widget
        run: BUILD_WIDGET=true npm run build
        env:
          NODE_ENV: production
      
      - name: Upload to CDN
        run: |
          # Your CDN upload commands here
          # Example: aws s3 sync dist/ s3://your-bucket/
```

## Troubleshooting

### Build Fails

1. **Clear cache**: `rm -rf node_modules dist && npm install`
2. **Check Node version**: `node --version` (should be 16+)
3. **Check dependencies**: `npm audit fix`

### Large Bundle Size

1. **Check imports**: Ensure you're not importing entire libraries
2. **Analyze bundle**: Use rollup-plugin-visualizer
3. **Remove unused deps**: Check package.json for unused packages

### Widget Not Loading

1. **Check build output**: Verify files exist in `dist/`
2. **Check file paths**: Ensure paths are correct in HTML
3. **Check CORS**: Verify CDN allows cross-origin requests
4. **Check console**: Look for JavaScript errors

## Production Checklist

Before deploying to production:

- [ ] Build with `BUILD_WIDGET=true npm run build`
- [ ] Test widget on sample HTML page
- [ ] Verify bundle size is acceptable (< 200KB gzipped)
- [ ] Test on multiple browsers
- [ ] Test on mobile devices
- [ ] Verify CORS headers
- [ ] Test with real Supabase credentials
- [ ] Check console for errors
- [ ] Test auto-open functionality
- [ ] Test email summary feature
- [ ] Set up monitoring/error tracking
- [ ] Document widget version
- [ ] Update integration documentation

## Support

For build issues, check:
1. Build logs for errors
2. Node.js version compatibility
3. Dependencies are up to date
4. Vite configuration is correct

---

**Ready to build?** Run `BUILD_WIDGET=true npm run build` to create your embeddable widget!
