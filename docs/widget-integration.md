# ZeroHassle Chat Widget - Integration Guide

## Overview

The ZeroHassle Chat Widget is an embeddable AI-powered chat component that can be integrated into any website with a simple script tag. It provides intelligent customer support, lead generation, and interactive assistance powered by advanced language models.

## Quick Start

### Basic Integration

Add this script tag to your HTML, just before the closing `</body>` tag:

```html
<script 
  src="https://your-domain.example/chat-widget-loader.js"
  data-supabase-url="YOUR_SUPABASE_URL"
  data-supabase-key="YOUR_ANON_KEY"
  data-primary-color="#F58220"
  data-position="bottom-right"
  async
></script>
```

Replace `YOUR_SUPABASE_URL` and `YOUR_ANON_KEY` with your actual Supabase credentials.

## Configuration

### Required Attributes

| Attribute | Description | Example |
|-----------|-------------|---------|
| `data-supabase-url` | Your Supabase project URL | `https://xxx.supabase.co` |
| `data-supabase-key` | Your Supabase public anon key | `your-publishable-key` |

### Optional Attributes

| Attribute | Type | Default | Description |
|-----------|------|---------|-------------|
| `data-primary-color` | string | `#F58220` | Brand color (hex format) |
| `data-position` | string | `bottom-right` | Widget position: `bottom-right`, `bottom-left`, `top-right`, `top-left` |
| `data-greeting` | string | Default greeting | Custom welcome message shown when chat opens |
| `data-auto-open` | boolean | `false` | Automatically open chat on page load |
| `data-open-delay` | number | `0` | Delay (ms) before auto-opening chat |

## Integration Examples

### Example 1: Basic Setup

```html
<!DOCTYPE html>
<html>
<head>
  <title>My Website</title>
</head>
<body>
  <h1>Welcome to my website</h1>
  
  <!-- Your content here -->
  
  <script 
    src="https://your-domain.example/chat-widget-loader.js"
    data-supabase-url="https://your-project-ref.supabase.co"
    data-supabase-key="your_anon_key_here"
    async
  ></script>
</body>
</html>
```

### Example 2: Custom Branding

```html
<script 
  src="https://your-domain.example/chat-widget-loader.js"
  data-supabase-url="https://your-project-ref.supabase.co"
  data-supabase-key="your_anon_key_here"
  data-primary-color="#0066FF"
  data-position="bottom-left"
  data-greeting="Hi! How can I help you today?"
  async
></script>
```

### Example 3: Auto-Open After Delay

```html
<script 
  src="https://your-domain.example/chat-widget-loader.js"
  data-supabase-url="https://your-project-ref.supabase.co"
  data-supabase-key="your_anon_key_here"
  data-auto-open="true"
  data-open-delay="5000"
  async
></script>
```

### Example 4: JavaScript API (Advanced)

For more control, you can use the JavaScript API directly:

```html
<!-- Load the widget script -->
<script src="https://your-lovable-app.com/zerohassle-chat-widget.js" async></script>

<script>
  // Initialize with custom configuration
  ZeroHassleChat.init({
    supabaseUrl: 'https://your-project-ref.supabase.co',
    supabaseKey: 'your_anon_key_here',
    primaryColor: '#F58220',
    position: 'bottom-right',
    greeting: 'Welcome! Ask me anything.',
    autoOpen: false,
    openDelay: 0
  });

  // Programmatic control
  // Open chat programmatically
  function openChat() {
    ZeroHassleChat.open();
  }

  // Close chat programmatically
  function closeChat() {
    ZeroHassleChat.close();
  }

  // Destroy widget (remove from page)
  function removeWidget() {
    ZeroHassleChat.destroy();
  }
</script>

<!-- Trigger from your own button -->
<button onclick="openChat()">Chat with us</button>
```

## Platform-Specific Integration

### WordPress

1. Install a plugin that allows custom HTML/JavaScript (e.g., "Insert Headers and Footers")
2. Add the widget script to the footer section
3. Save and publish

```html
<script 
  src="https://your-domain.example/chat-widget-loader.js"
  data-supabase-url="YOUR_SUPABASE_URL"
  data-supabase-key="YOUR_ANON_KEY"
  async
></script>
```

### Shopify

1. Go to Online Store > Themes > Actions > Edit code
2. Open `theme.liquid`
3. Add the widget script before `</body>`
4. Save

### Webflow

1. Go to Project Settings > Custom Code
2. Add the widget script to the Footer Code section
3. Publish your site

### Magento 2 (CMS Static Block + Layout Update)

The recommended approach uses a **CMS Static Block** combined with a **Widget Layout Update** to display the chat on all pages without editing theme files.

**Step 1: Create a CMS Static Block**

1. Navigate to **Content → Blocks** in the Magento Admin Panel
2. Click **"Add New Block"**
3. Set **Block Title** to `ZeroHassle AI Chat Widget`
4. Set **Identifier** to `zerohassle_chat_widget`
5. Set **Store View** to `All Store Views`
6. Switch the content editor to **HTML/Source mode** and paste:

```html
<script src="https://your-domain.example/chat-widget-loader.js" async></script>
```

7. Click **"Save Block"**

**Step 2: Create a Widget with Layout Update (Display On = All Pages)**

1. Go to **Content → Widgets** and click **"Add Widget"**
2. Set **Type** to `CMS Static Block`, choose your **Design Theme**, click **"Continue"**
3. Under **Storefront Properties**:
   - **Widget Title:** `ZeroHassle Chat Widget`
   - **Assign to Store Views:** `All Store Views`
4. Under **Layout Updates**, click **"Add Layout Update"**:
   - **Display on:** `All Pages`
   - **Container:** `Before Body End`
5. Under **Widget Options**, select the `ZeroHassle AI Chat Widget` block
6. Click **"Save"**

> **💡 Tip:** The `Before Body End` container ensures optimal loading performance. `Display on = All Pages` applies the widget globally — no per-page configuration needed.

> **⚠️ Important:** Flush your Magento cache (**System → Cache Management → Flush Magento Cache**) after saving for changes to take effect.

**Alternative: Direct XML Layout (for developers)**

Add the following to your theme's `default.xml`:

```xml
<!-- app/design/frontend/[Vendor]/[Theme]/Magento_Theme/layout/default.xml -->
<page xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
      xsi:noNamespaceSchemaLocation="urn:magento:framework:View/Layout/etc/page_configuration.xsd">
    <body>
        <referenceContainer name="before.body.end">
            <block class="Magento\Cms\Block\Block" name="zerohassle.chat.widget">
                <arguments>
                    <argument name="block_id" xsi:type="string">zerohassle_chat_widget</argument>
                </arguments>
            </block>
        </referenceContainer>
    </body>
</page>
```

### React/Next.js

```jsx
import { useEffect } from 'react';

function App() {
  useEffect(() => {
    // Load widget script
    const script = document.createElement('script');
    script.src = 'https://your-lovable-app.com/zerohassle-chat-widget.js';
    script.async = true;
    script.onload = () => {
      window.ZeroHassleChat.init({
        supabaseUrl: 'YOUR_SUPABASE_URL',
        supabaseKey: 'YOUR_ANON_KEY',
        primaryColor: '#F58220',
        position: 'bottom-right'
      });
    };
    document.body.appendChild(script);

    return () => {
      // Cleanup
      if (window.ZeroHassleChat) {
        window.ZeroHassleChat.destroy();
      }
    };
  }, []);

  return <div>Your app content</div>;
}
```

## Features

### AI-Powered Responses
The widget uses advanced language models to provide intelligent, context-aware responses to user questions.

### Conversation History
All conversations are saved to your Supabase database, allowing you to review customer interactions and improve your service.

### Email Summaries
Users can request a summary of their conversation sent to their email address. The sales team also receives a copy for follow-up.

### Clickable Links
URLs in messages are automatically detected and converted to clickable links.

### Mobile Responsive
The widget automatically adapts to different screen sizes and works seamlessly on mobile devices.

### Dark Mode Support
Automatically respects the user's system dark mode preference.

## Customization

### Styling
The widget uses CSS custom properties that can be overridden:

```html
<style>
  #zerohassle-chat-widget {
    /* Override widget styles */
  }
</style>
```

### Positioning
Control widget position using the `data-position` attribute:
- `bottom-right` (default)
- `bottom-left`
- `top-right`
- `top-left`

### Colors
Set your brand color using `data-primary-color`:

```html
data-primary-color="#FF6B6B"
```

## Browser Support

The widget supports all modern browsers:

- ✅ Chrome (latest 2 versions)
- ✅ Firefox (latest 2 versions)
- ✅ Safari (latest 2 versions)
- ✅ Edge (latest 2 versions)
- ✅ Mobile Safari (iOS)
- ✅ Chrome Mobile (Android)

## Performance

### Core Web Vitals Optimizations

The widget is designed to have **zero negative impact** on your site's Core Web Vitals:

| Metric | Impact | How We Achieve It |
|--------|--------|-------------------|
| **LCP** (Largest Contentful Paint) | ✅ None | Loads after page is interactive via `requestIdleCallback` |
| **CLS** (Cumulative Layout Shift) | ✅ None | Fixed positioning, no layout injection |
| **INP** (Interaction to Next Paint) | ✅ None | No animations during load, async initialization |
| **FCP** (First Contentful Paint) | ✅ None | Non-blocking script loading with `async` |

### Recommended Integration

For optimal performance, add these hints to your `<head>`:

```html
<!-- Preconnect to reduce API latency -->
<link rel="preconnect" href="https://your-project-ref.supabase.co" crossorigin>
<link rel="dns-prefetch" href="https://your-project-ref.supabase.co">
```

### Bundle Size
- Loader script: < 5KB (gzipped)
- Main widget bundle: ~150KB (gzipped)
- Total initial load: < 155KB

### Loading Strategy

## Troubleshooting

### Widget Not Appearing

1. **Check Configuration**: Ensure `data-supabase-url` and `data-supabase-key` are correct
2. **Check Console**: Open browser developer tools and look for error messages
3. **Check CORS**: Verify your Supabase project allows requests from your domain
4. **Check Script URL**: Ensure the script src URL is correct and accessible

### Widget Not Responding

1. **Check Network**: Look at Network tab in developer tools for failed requests
2. **Check Supabase**: Verify your Supabase project is active and edge functions are deployed
3. **Check Console Logs**: Look for JavaScript errors in the console

### Styling Conflicts

If the widget styles conflict with your site:

1. The widget uses Shadow DOM for style isolation
2. Your site's CSS should not affect the widget
3. If issues persist, check for global CSS resets affecting positioning

### CORS Errors

If you see CORS errors:

1. Edge functions already have CORS enabled
2. Ensure you're using the public anon key (not the secret service key)
3. Check that your domain is properly configured

## Security

### API Keys
- Only use the **public anon key** (client-side safe)
- Never expose your **service_role key** in client-side code
- All sensitive operations use Row Level Security (RLS)

### Data Privacy
- Conversations are stored securely in Supabase
- No data is shared with third parties
- Users can request conversation summaries via email

### Rate Limiting
The widget includes built-in rate limiting to prevent abuse.

## Support

For issues or questions:

1. Check this documentation
2. Review the [demo page](https://your-lovable-app.com/demo.html)
3. Contact support via the widget on our website

## Version History

### v1.0.0 (2025-01-08)
- Initial release
- Shadow DOM integration
- Configurable positioning and colors
- AI-powered responses
- Email summaries
- Auto-open functionality
- Mobile responsive design

---

**Need Help?** Try the widget on your site and chat with our team for personalized assistance!
