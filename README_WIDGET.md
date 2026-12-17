# ZeroHassle Embeddable Chat Widget

An AI-powered chat widget that can be embedded on any website. Built with React, TypeScript, and Supabase.

## 🚀 Quick Start

### For Website Owners (Embedding the Widget)

Add this single script tag to your website - no configuration needed:

```html
<script src="https://your-domain.example/chat-widget-loader.js" async></script>
```

**That's it!** All settings (colors, position, greeting, etc.) are managed centrally from your ZeroHassle admin dashboard. See [docs/widget-integration.md](./docs/widget-integration.md) for detailed integration instructions.

### For Administrators (Managing Configurations)

Visit `/widget-config` in your Lovable project to manage widget settings for each client domain.

### For Developers (Building the Widget)

See [BUILD_WIDGET.md](./BUILD_WIDGET.md) for build instructions.

## 📚 Documentation

- **[Integration Guide](./docs/widget-integration.md)** - How to embed the widget on your website
- **[Build Guide](./BUILD_WIDGET.md)** - How to build and distribute the widget
- **[Demo Page](./public/demo.html)** - Live demo with examples

## ✨ Features

- 🤖 **AI-Powered** - Intelligent responses using advanced language models
- 🎛️ **Centralized Management** - Configure all widgets from one dashboard
- 🌐 **Domain-Based Settings** - Different configurations per client
- 🎨 **Customizable** - Brand colors, positioning, and greeting messages
- 📧 **Email Summaries** - Users can request chat transcripts
- 🔗 **Clickable Links** - Automatic URL detection and linking
- 📱 **Responsive** - Works on desktop, tablet, and mobile
- 🔒 **Secure** - Built on Supabase with proper authentication
- 🛡️ **IP Whitelisting** - Control which domains/IPs can use the widget
- ⚡ **Fast** - Lightweight bundle with async loading
- 🌐 **Cross-Browser** - Works on all modern browsers
- 🎯 **Auto-Open** - Optional auto-open functionality
- 📊 **Analytics** - Track widget usage per domain
- 🔄 **Live Updates** - Change settings without client code changes

## 🛠️ Tech Stack

- **Frontend**: React 18, TypeScript
- **UI**: Tailwind CSS, shadcn/ui components
- **Backend**: Supabase (Database, Edge Functions, Storage)
- **AI**: Lovable AI with Google Gemini models
- **Build**: Vite (library mode, IIFE format)
- **Isolation**: Shadow DOM for CSS isolation

## 📦 Project Structure

```
.
├── src/
│   ├── components/
│   │   └── ChatWidget.tsx          # Main widget component (configurable)
│   ├── widget-entry.tsx            # Widget entry point with Shadow DOM
│   └── ...
├── public/
│   ├── chat-widget-loader.js       # Lightweight loader script
│   └── demo.html                   # Live demo page
├── docs/
│   └── widget-integration.md       # Integration documentation
├── BUILD_WIDGET.md                 # Build instructions
└── README_WIDGET.md                # This file
```

## 🔧 Configuration Management

### Centralized Configuration System

All widget settings are now managed centrally through the admin interface at `/widget-config`:

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `domain` | string | - | Client's website domain (auto-detected) |
| `primary_color` | string | `#F58220` | Brand color (hex format) |
| `position` | string | `bottom-right` | Widget position on page |
| `greeting` | string | Default | Custom welcome message |
| `auto_open` | boolean | `false` | Auto-open on page load |
| `open_delay` | number | `0` | Auto-open delay (ms) |
| `enabled` | boolean | `true` | Enable/disable widget for domain |

### Benefits of Centralized Configuration

✅ **Zero client configuration** - Clients just add one script tag  
✅ **Live updates** - Change colors, greetings, positions instantly  
✅ **Domain-specific** - Different settings for each client  
✅ **A/B testing** - Easy to test different configurations  
✅ **Security** - API credentials never exposed to clients  

### Legacy Configuration (Deprecated)

The old data-attribute configuration is now deprecated but still supported for backward compatibility:

```html
<!-- Old method (still works but not recommended) -->
<script 
  src="..."
  data-supabase-url="YOUR_URL"
  data-supabase-key="YOUR_KEY"
  data-primary-color="#F58220"
></script>
```

## 🎨 Customization Examples

### Admin Dashboard Configuration

Visit `/widget-config` in your Lovable project to:

1. **Add New Domain** - Configure widget for a new client
2. **Edit Settings** - Update colors, position, greeting messages
3. **Manage IP Whitelist** - Control which IPs/domains can access the widget
4. **Enable/Disable** - Turn widget on/off per domain
5. **Test Changes** - Preview how changes look instantly

### IP Whitelisting & Access Control

For security, the widget includes IP whitelisting functionality:

- **Default Access**: `your-domain.example` is whitelisted by default
- **Custom Access**: Add client IPs or domains through the admin interface
- **Access Control**: Only whitelisted IPs/domains can use the widget
- **Easy Management**: Enable/disable access without code changes

To add a new client:
1. Go to `/widget-config` → **IP Whitelist** tab
2. Click **Add IP/Domain**
3. Enter the client's IP address or domain name
4. Add a description (e.g., "Client ABC - Production Site")
5. Save the entry

The widget will automatically check the whitelist before loading.

### Example Configurations

**Default Configuration:**
- Domain: `default`
- Used when specific domain not found
- Can be customized as fallback settings

**Client-Specific:**
- Domain: `example.com`
- Primary Color: `#0066FF`
- Position: `bottom-left`
- Greeting: "Welcome to Example Corp!"
- Auto-open: After 3 seconds

**High-Traffic Site:**
- Domain: `shop.example.com`
- Primary Color: `#10B981`
- Position: `bottom-right`
- Auto-open: Disabled
- Greeting: "Need help? Chat with us!"

## 🔐 Security

### Public vs Private Keys

- ✅ **Use**: Public anon key (`data-supabase-key`)
- ❌ **Never Use**: Service role key (keep this secret!)

### Row Level Security (RLS)

All database tables have RLS policies enabled:
- Conversations: Anyone can create and view
- Messages: Anyone can create and view
- Knowledge Base: Read-only for everyone

### CORS

Edge functions are configured to accept requests from any domain:
```javascript
'Access-Control-Allow-Origin': '*'
```

### Domain Tracking

Widget usage is tracked by domain in the `chat_conversations.source_domain` column for analytics and security monitoring.

## 📊 Analytics

Track widget usage with Supabase queries:

```sql
-- Count conversations by domain
SELECT 
  source_domain, 
  COUNT(*) as conversation_count
FROM chat_conversations
WHERE source_domain IS NOT NULL
GROUP BY source_domain
ORDER BY conversation_count DESC;

-- Recent widget activity
SELECT 
  source_domain,
  created_at,
  id
FROM chat_conversations
WHERE created_at > NOW() - INTERVAL '7 days'
ORDER BY created_at DESC;
```

## 🚢 Deployment

### Option 1: Host on Lovable App

```bash
# Build widget
BUILD_WIDGET=true npm run build

# Copy to public directory
cp dist/zerohassle-chat-widget.* public/

# Deploy your Lovable app
# Files will be at: https://your-app.lovable.app/zerohassle-chat-widget.js
```

### Option 2: CDN (Recommended)

Upload built files to:
- Cloudflare CDN
- AWS CloudFront
- Bunny CDN
- Any CDN provider

See [BUILD_WIDGET.md](./BUILD_WIDGET.md) for detailed deployment instructions.

## 🧪 Testing

### Local Testing

1. Build the widget:
   ```bash
   BUILD_WIDGET=true npm run build
   ```

2. Copy to public:
   ```bash
   cp dist/zerohassle-chat-widget.* public/
   ```

3. Start dev server:
   ```bash
   npm run dev
   ```

4. Open demo:
   ```
   http://localhost:8080/demo.html
   ```

### Cross-Browser Testing

Test on:
- ✅ Chrome (latest 2 versions)
- ✅ Firefox (latest 2 versions)
- ✅ Safari (latest 2 versions)
- ✅ Edge (latest 2 versions)
- ✅ Mobile Safari (iOS)
- ✅ Chrome Mobile (Android)

## 🤝 Contributing

### Building New Features

1. Update `src/components/ChatWidget.tsx`
2. Test changes in main app
3. Build widget: `BUILD_WIDGET=true npm run build`
4. Test embedded widget on demo page
5. Update documentation

### Adding AI Capabilities

The widget uses Lovable AI via edge functions. To add new AI features:

1. Update `supabase/functions/ai-chat/index.ts`
2. Test edge function
3. Update widget to use new functionality
4. Rebuild and test

## 📝 License

This project is part of the ZeroHassle application.

## 💬 Support

- **Documentation**: See [docs/widget-integration.md](./docs/widget-integration.md)
- **Demo**: Visit [demo page](./public/demo.html)
- **Issues**: Use the chat widget on our site!

## 🎯 Roadmap

- [ ] npm package for React/Vue/Angular
- [ ] TypeScript types package
- [ ] Webhook support for conversation events
- [ ] Custom UI themes
- [ ] Multi-language support
- [ ] Voice input support
- [ ] File upload support
- [ ] Co-browsing capabilities

---

**Ready to embed?** Check out the [Integration Guide](./docs/widget-integration.md) to get started!
