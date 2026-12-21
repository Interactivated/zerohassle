import {
  Sparkles,
  Zap,
  Brain,
  Rocket,
  Users,
  DollarSign,
  CheckCircle2,
  Clock,
  Play,
  ArrowRight,
  MessageSquare,
  Shield,
  Globe,
  Menu,
  Headphones,
} from "lucide-react";
import { ZeroHassleLogo } from "@/components/ZeroHassleLogo";
import { Button } from "@/components/ui/button";
import { lazy, Suspense, useState, useEffect, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuthSession } from "@/hooks/useAuthSession";
import { WelcomeOnboarding } from "@/components/WelcomeOnboarding";
import heroBgWebp from "@/assets/hero-bg.webp";
import heroBgJpg from "@/assets/hero-bg.jpg";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AnimatedSection } from "@/components/AnimatedSection";
import {
  ServiceCardSkeleton,
  StepCardSkeleton,
  PricingCardSkeleton,
  TestimonialCardSkeleton,
  MetricCardSkeleton,
  ContactFormSkeleton,
} from "@/components/skeletons/CardSkeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { SEOHead, jsonLdSchemas } from "@/components/SEOHead";

// Lazy load heavy components for better initial page performance
import type { ChatWidgetProps } from "@/components/ChatWidget";
const ChatWidget = lazy(() => import("@/components/ChatWidget").then((m) => ({ default: m.ChatWidget })));
const ContactForm = lazy(() => import("@/components/ContactForm").then((m) => ({ default: m.ContactForm })));
const ServiceCard = lazy(() => import("@/components/ServiceCard").then((m) => ({ default: m.ServiceCard })));
const StepCard = lazy(() => import("@/components/StepCard").then((m) => ({ default: m.StepCard })));
const TestimonialCard = lazy(() =>
  import("@/components/TestimonialCard").then((m) => ({ default: m.TestimonialCard })),
);
const MetricCounter = lazy(() => import("@/components/MetricCounter").then((m) => ({ default: m.MetricCounter })));
const SupportNotificationBadge = lazy(() =>
  import("@/components/SupportNotificationBadge").then((m) => ({ default: m.SupportNotificationBadge })),
);
const PricingSection = lazy(() =>
  import("@/components/PricingSection").then((m) => ({ default: m.PricingSection })),
);

// FAQ data for structured data
const homepageFaqs = [
  { question: "What is ZeroHassle AI?", answer: "ZeroHassle AI is an AI-powered customer support solution that helps businesses provide 24/7 automated customer service through intelligent chatbots, live chat, and ticketing systems." },
  { question: "How quickly can I set up ZeroHassle AI?", answer: "You can set up ZeroHassle AI in minutes. Simply create an account, add your website, and our AI will automatically learn from your content to provide accurate support." },
  { question: "Does ZeroHassle AI work with my existing tools?", answer: "Yes, ZeroHassle AI integrates with popular platforms and can be embedded on any website with a simple code snippet." },
  { question: "Is there a free plan available?", answer: "Yes, we offer a free plan that includes 1 widget, 100 messages per month, and 7-day chat history retention." },
  { question: "Is my data secure with ZeroHassle AI?", answer: "Absolutely. We are GDPR compliant, use enterprise-grade encryption, and implement row-level security to protect your data." },
];

const Index = () => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [scheduleDemoOpen, setScheduleDemoOpen] = useState(false);
  const [liveDemoOpen, setLiveDemoOpen] = useState(false);
  const [onboardingPreviewOpen, setOnboardingPreviewOpen] = useState(false);
  const [onboardingPreviewCreating, setOnboardingPreviewCreating] = useState(false);
  
  // Use centralized auth session - no duplicate listeners
  const { user, isInitialized } = useAuthSession();
  const isAuthenticated = !!user;

  // Listen for chat widget requesting to open schedule demo
  useEffect(() => {
    const handleOpenScheduleDemo = () => {
      setScheduleDemoOpen(true);
    };

    window.addEventListener("openScheduleDemo", handleOpenScheduleDemo);

    return () => {
      window.removeEventListener("openScheduleDemo", handleOpenScheduleDemo);
    };
  }, []);

  // Check admin role when user changes
  useEffect(() => {
    const checkAdminRole = async () => {
      if (!user) {
        setIsAdmin(false);
        return;
      }

      try {
        const { data: roles } = await supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", user.id)
          .eq("role", "admin")
          .single();

        setIsAdmin(!!roles);
      } catch {
        setIsAdmin(false);
      }
    };

    if (isInitialized) {
      checkAdminRole();
    }
  }, [user, isInitialized]);

  // Fetch widget config for the current domain so the preview widget matches DB settings
  const [widgetConfig, setWidgetConfig] = useState<{
    widgetVariant?: "bubble" | "pill" | "text-bar" | "dark-minimal" | "atlas-dark";
    primaryColor?: string;
    widgetTitle?: string;
    welcomeMessage?: string;
    greeting?: string;
    position?: "bottom-right" | "bottom-left" | "top-right" | "top-left";
    widgetFont?: string | null;
    quickHelpTiles?: ChatWidgetProps['quickHelpTiles'];
    widgetId?: string;
    ticketsEnabled?: boolean;
    multiChatEnabled?: boolean;
  } | null>(null);

  useEffect(() => {
    const fetchWidgetConfig = async () => {
      try {
        const hostname = window.location.hostname;
        
        // Build candidate domains: the raw hostname, plus common Lovable preview/publish variants
        const candidates = [hostname];
        // lovableproject.com preview → lovable.app preview
        const projectIdMatch = hostname.match(/^([a-f0-9-]+)\.lovableproject\.com$/);
        if (projectIdMatch) {
          candidates.push(`id-preview--${projectIdMatch[1]}.lovable.app`);
        }
        // Also try www-stripped and www-prefixed
        if (hostname.startsWith("www.")) {
          candidates.push(hostname.replace("www.", ""));
        } else {
          candidates.push(`www.${hostname}`);
        }

        const cols = "id, widget_variant, primary_color, widget_title, welcome_message, greeting, position, widget_font, quick_help_tiles, tickets_enabled, multi_chat_enabled";

        const { data, error } = await supabase
          .from("widget_configurations")
          .select(cols)
          .in("domain", candidates)
          .eq("enabled", true)
          .limit(1)
          .maybeSingle();

        if (!error && data) {
          setWidgetConfig({
            widgetId: data.id,
            widgetVariant: data.widget_variant as ChatWidgetProps['widgetVariant'],
            primaryColor: data.primary_color,
            widgetTitle: data.widget_title || undefined,
            welcomeMessage: data.welcome_message || undefined,
            greeting: data.greeting || undefined,
            position: data.position as ChatWidgetProps['position'],
            widgetFont: data.widget_font,
            quickHelpTiles: data.quick_help_tiles as unknown as ChatWidgetProps['quickHelpTiles'],
            ticketsEnabled: data.tickets_enabled,
            multiChatEnabled: data.multi_chat_enabled,
          });
        }
      } catch (e) {
        console.warn("[Index] Could not fetch widget config for preview:", e);
      }
    };
    fetchWidgetConfig();
  }, []);

  // Note: subscription checkout is initiated from the dashboard / Pricing page
  // CTAs, not from the homepage pricing cards (which now route to sign-up).

  const scrollToSection = (sectionId: string) => {
    const element = document.getElementById(sectionId);
    if (element) {
      element.scrollIntoView({ behavior: "smooth" });
      setMobileMenuOpen(false);
    }
  };

  // Combined JSON-LD for homepage including FAQ
  const homepageJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      jsonLdSchemas.organization,
      jsonLdSchemas.softwareApplication,
      jsonLdSchemas.faqPage(homepageFaqs),
    ],
  };

  return (
    <>
      <SEOHead
        title="ZeroHassle AI - The Smartest AI Assistant for Your Website"
        description="Train your AI assistant in minutes. Deploy in seconds. Delight your customers forever. Fully product-aware, works with all LLMs. Start your free trial today."
        canonicalUrl="https://zerohassle.dev"
        jsonLd={homepageJsonLd}
      />
      <div className="min-h-screen overflow-hidden" style={{ minHeight: "100vh" }}>
        {/* Navigation Header */}
        <header className="fixed top-0 left-0 right-0 z-50 glass-strong border-b border-border/40">
          <nav className="container mx-auto px-4 sm:px-6">
            <div className="flex items-center justify-between h-16">
              {/* Logo */}
              <div className="flex-shrink-0">
                <ZeroHassleLogo size="medium" priority />
              </div>

              {/* Desktop Navigation */}
              <div className="hidden lg:flex items-center lg:justify-around xl:justify-normal lg:w-full xl:w-auto xl:space-x-8">
                <button
                  onClick={() => scrollToSection("features")}
                  className="text-sm font-medium hover:text-primary transition-colors"
                >
                  Features
                </button>
                <button
                  onClick={() => scrollToSection("how-it-works")}
                  className="text-sm font-medium hover:text-primary transition-colors"
                >
                  How It Works
                </button>
                <button
                  onClick={() => scrollToSection("pricing")}
                  className="text-sm font-medium hover:text-primary transition-colors"
                >
                  Pricing
                </button>
                <button
                  onClick={() => scrollToSection("testimonials")}
                  className="text-sm font-medium hover:text-primary transition-colors"
                >
                  Testimonials
                </button>
                <button
                  onClick={() => scrollToSection("contact")}
                  className="text-sm font-medium hover:text-primary transition-colors"
                >
                  Contact
                </button>
                {isAdmin && (
                  <>
                    <button
                      onClick={() => (window.location.href = "/admin/chat-logs")}
                      className="text-sm font-medium hover:text-primary transition-colors"
                    >
                      Chat Logs
                    </button>
                    <button
                      onClick={() => (window.location.href = "/admin/users")}
                      className="text-sm font-medium hover:text-primary transition-colors"
                    >
                      Users
                    </button>
                    <button
                      onClick={() => setOnboardingPreviewOpen(true)}
                      className="text-sm font-medium hover:text-primary transition-colors flex items-center gap-1"
                    >
                      <Rocket className="w-3.5 h-3.5" />
                      Onboarding Flow
                    </button>
                  </>
                )}
              </div>

              {/* Desktop CTA */}
              <div className="hidden lg:flex items-center gap-2">
                <ThemeToggle />
                {isAuthenticated && (
                  <Suspense fallback={<Skeleton className="w-10 h-10 rounded-full" />}>
                    <SupportNotificationBadge />
                  </Suspense>
                )}
                <Button onClick={() => (window.location.href = isAuthenticated ? "/widget" : "/auth?mode=register")} className="gradient-accent text-white">
                  {isAuthenticated ? "Dashboard" : "Start Free Trial"}
                </Button>
              </div>

              {/* Mobile Menu Button */}
              <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
                <SheetTrigger asChild className="lg:hidden">
                  <Button variant="ghost" size="icon">
                    <Menu className="h-6 w-6" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="right" className="w-[300px] sm:w-[400px]">
                  <nav className="flex flex-col space-y-6">
                    <div className="flex items-start pb-4 border-b">
                      <ThemeToggle />
                    </div>
                    <button
                      onClick={() => scrollToSection("features")}
                      className="text-lg font-medium hover:text-primary transition-colors text-left"
                    >
                      Features
                    </button>
                    <button
                      onClick={() => scrollToSection("how-it-works")}
                      className="text-lg font-medium hover:text-primary transition-colors text-left"
                    >
                      How It Works
                    </button>
                    <button
                      onClick={() => scrollToSection("pricing")}
                      className="text-lg font-medium hover:text-primary transition-colors text-left"
                    >
                      Pricing
                    </button>
                    <button
                      onClick={() => scrollToSection("testimonials")}
                      className="text-lg font-medium hover:text-primary transition-colors text-left"
                    >
                      Testimonials
                    </button>
                    <button
                      onClick={() => scrollToSection("contact")}
                      className="text-lg font-medium hover:text-primary transition-colors text-left"
                    >
                      Contact
                    </button>
                    {isAdmin && (
                      <>
                        <div className="border-t pt-4">
                          <span className="text-sm font-medium text-muted-foreground">Admin</span>
                        </div>
                        <button
                          onClick={() => {
                            window.location.href = "/admin/chat-logs";
                            setMobileMenuOpen(false);
                          }}
                          className="text-lg font-medium hover:text-primary transition-colors text-left"
                        >
                          Chat Logs
                        </button>
                        <button
                          onClick={() => {
                            window.location.href = "/admin/users";
                            setMobileMenuOpen(false);
                          }}
                          className="text-lg font-medium hover:text-primary transition-colors text-left"
                        >
                          Users
                        </button>
                        <button
                          onClick={() => {
                            setOnboardingPreviewOpen(true);
                            setMobileMenuOpen(false);
                          }}
                          className="text-lg font-medium hover:text-primary transition-colors text-left flex items-center gap-2"
                        >
                          <Rocket className="w-4 h-4" />
                          Onboarding Flow
                        </button>
                      </>
                    )}
                    <button
                      onClick={() => (window.location.href = "/auth")}
                      className="text-lg font-medium hover:text-primary transition-colors text-left"
                    >
                      Login
                    </button>
                    <Button
                      onClick={() => (window.location.href = "/auth?mode=register")}
                      className="gradient-accent text-white w-full mt-4"
                    >
                      Start Free Trial
                    </Button>
                  </nav>
                </SheetContent>
              </Sheet>
            </div>
          </nav>
        </header>

        {/* Hero Section - Split screen with gradient mesh */}
        <section
          className="relative min-h-screen flex items-center justify-center overflow-hidden pt-16"
          style={{ contentVisibility: "visible", containIntrinsicSize: "0 100vh" }}
        >
          {/* Background layers - optimized with eager loading for LCP */}
          <picture>
            <source srcSet={heroBgWebp} type="image/webp" />
            <img
              src={heroBgJpg}
              alt=""
              loading="eager"
              fetchPriority="high"
              className="absolute inset-0 w-full h-full object-cover"
              width={1920}
              height={1080}
              decoding="async"
            />
          </picture>
          <div className="absolute inset-0 bg-gradient-to-b from-background/95 via-background/90 to-background" />
          <div className="absolute inset-0 gradient-mesh opacity-60" />

          {/* Floating orbs */}
          <div className="absolute top-20 left-10 w-64 h-64 bg-primary/20 rounded-full blur-3xl animate-float" />
          <div
            className="absolute bottom-20 right-10 w-80 h-80 bg-accent/20 rounded-full blur-3xl animate-float"
            style={{ animationDelay: "1s" }}
          />

          <div className="container mx-auto px-6 relative z-10 py-20">
            <div className="max-w-6xl mx-auto">
              <AnimatedSection animation="fade-in-up">
                <div className="text-center mb-12">
                  {/* Trust signals */}
                  <div className="inline-flex items-center gap-2 glass px-4 py-2 rounded-full mb-8">
                    <Sparkles className="w-4 h-4 text-primary" />
                    <span className="text-sm font-medium">Trusted by 500+ businesses worldwide</span>
                  </div>

                  {/* Main headline */}
                  <h1 className="text-6xl md:text-8xl font-bold mb-6 leading-tight">
                    The <span className="text-gradient">Smartest</span>
                    <br />
                    AI Assistant
                    <br />
                    <span className="text-foreground/70">for Your Website</span>
                  </h1>

                  {/* Subheadline */}
                  <p className="text-xl md:text-2xl text-muted-foreground max-w-3xl mx-auto mb-4 leading-relaxed">
                    Train in Minutes. Deploy in Seconds. Delight Your Customers Forever.
                  </p>
                  <p className="text-lg text-muted-foreground max-w-2xl mx-auto mb-12">
                    Agentic AI Powered Support for your product, site, or ecommerce with Livechat, Support Desk, Ticketing System, and AI Assistant
                  </p>

                  {/* CTA */}
                  <div className="flex items-center justify-center mb-12">
                    <Button
                      size="lg"
                      className="gradient-accent text-white font-semibold px-10 py-7 text-lg shadow-glow hover:shadow-xl transition-all hover:scale-105"
                      onClick={() => (window.location.href = "/auth?mode=register")}
                    >
                      Start Free Trial
                      <Rocket className="ml-2 w-5 h-5" />
                    </Button>
                  </div>

                  {/* Trust indicators */}
                  <div className="flex flex-wrap items-center justify-center gap-6 text-sm text-muted-foreground">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-primary" />
                      <span>No credit card required</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-primary" />
                      <span>30-day trial — all Pro features</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-primary" />
                      <span>5-minute setup</span>
                    </div>
                  </div>
                </div>
              </AnimatedSection>

              {/* Metrics */}
              <AnimatedSection delay={200}>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-4xl mx-auto">
                  <div className="glass rounded-2xl p-6 text-center" style={{ minHeight: "100px" }}>
                    <Suspense fallback={<MetricCardSkeleton />}>
                      <div className="text-4xl font-bold text-gradient mb-2">
                        <MetricCounter end={500} suffix="+" />
                      </div>
                      <div className="text-sm text-muted-foreground">Active Businesses</div>
                    </Suspense>
                  </div>
                  <div className="glass rounded-2xl p-6 text-center" style={{ minHeight: "100px" }}>
                    <Suspense fallback={<MetricCardSkeleton />}>
                      <div className="text-4xl font-bold text-gradient mb-2">
                        <MetricCounter end={10} suffix="K+" />
                      </div>
                      <div className="text-sm text-muted-foreground">Conversations Daily</div>
                    </Suspense>
                  </div>
                  <div className="glass rounded-2xl p-6 text-center" style={{ minHeight: "100px" }}>
                    <Suspense fallback={<MetricCardSkeleton />}>
                      <div className="text-4xl font-bold text-gradient mb-2">
                        <MetricCounter end={98} suffix="%" />
                      </div>
                      <div className="text-sm text-muted-foreground">Satisfaction Rate</div>
                    </Suspense>
                  </div>
                </div>
              </AnimatedSection>
            </div>
          </div>
        </section>

        {/* How It Works Section */}
        <section id="how-it-works" className="py-32 px-6 relative">
          <div className="absolute inset-0 gradient-subtle" />

          <div className="container mx-auto max-w-6xl relative z-10">
            <AnimatedSection>
              <div className="text-center mb-20">
                <h2 className="text-5xl md:text-6xl font-bold mb-6">
                  <span className="text-gradient">Simple</span> 3-Step Setup
                </h2>
                <p className="text-xl text-muted-foreground max-w-2xl mx-auto">
                  Go from signup to live AI assistant in under 5 minutes
                </p>
              </div>
            </AnimatedSection>

            <div className="grid md:grid-cols-3 gap-8 relative">
              {/* Connecting lines */}
              <div className="hidden md:block absolute top-20 left-1/3 right-1/3 h-0.5 bg-gradient-to-r from-primary via-accent to-primary opacity-30" />

              <AnimatedSection animation="slide-in-left" delay={100}>
                <Suspense fallback={<StepCardSkeleton />}>
                  <StepCard
                    step={1}
                    icon={Users}
                    title="Sign Up"
                    description="Create your account with Google or Facebook in seconds. No technical knowledge required."
                  />
                </Suspense>
              </AnimatedSection>

              <AnimatedSection animation="fade-in-up" delay={200}>
                <Suspense fallback={<StepCardSkeleton />}>
                  <StepCard
                    step={2}
                    icon={Brain}
                    title="Train Your AI"
                    description="Upload your product data, docs, or connect your knowledge base. Our AI learns your business instantly."
                  />
                </Suspense>
              </AnimatedSection>

              <AnimatedSection animation="slide-in-right" delay={300}>
                <Suspense fallback={<StepCardSkeleton />}>
                  <StepCard
                    step={3}
                    icon={Zap}
                    title="Deploy"
                    description="Copy one line of code to your website. Your AI assistant is now live and ready to help customers."
                  />
                </Suspense>
              </AnimatedSection>
            </div>
          </div>
        </section>

        {/* Features Section */}
        <section id="features" className="py-32 px-6">
          <div className="container mx-auto max-w-7xl">
            <AnimatedSection>
              <div className="text-center mb-20">
                <h2 className="text-5xl md:text-6xl font-bold mb-6">
                  <span className="text-gradient">Powerful</span> Features
                </h2>
                <p className="text-xl text-muted-foreground max-w-2xl mx-auto">
                  Everything you need to deliver world-class customer support
                </p>
              </div>
            </AnimatedSection>

            <div className="grid md:grid-cols-3 gap-8">
              <AnimatedSection animation="slide-in-left" delay={100}>
                <Suspense fallback={<ServiceCardSkeleton />}>
                  <ServiceCard
                    icon={Globe}
                    title="Auto-Learn Your Website"
                    description="Our AI automatically crawls and learns from your website content, docs, and products."
                    features={[
                      "Auto-crawl your entire website",
                      "Built-in knowledge base management",
                      "CSV/PDF upload support",
                      "Google Drive integration (Plus)",
                    ]}
                    extraFeatures={[
                      "Real-time content sync",
                      "Multi-language support",
                      "Smart content filtering",
                    ]}
                  />
                </Suspense>
              </AnimatedSection>

              <AnimatedSection animation="fade-in-up" delay={200}>
                <Suspense fallback={<ServiceCardSkeleton />}>
                  <ServiceCard
                    icon={Headphones}
                    title="Complete Support System"
                    description="Full-featured support desk with ticketing and live chat for your team."
                    features={[
                      "Full support desk included",
                      "Ticketing system (Pro+)",
                      "Live chat with human agents (Pro+)",
                      "Up to 5 support admins (Plus)",
                    ]}
                    extraFeatures={[
                      "Agent performance analytics",
                      "Custom ticket workflows",
                      "Priority routing",
                    ]}
                  />
                </Suspense>
              </AnimatedSection>

              <AnimatedSection animation="slide-in-right" delay={300}>
                <Suspense fallback={<ServiceCardSkeleton />}>
                  <ServiceCard
                    icon={Zap}
                    title="5-Minute Setup"
                    description="Get started in minutes with our simple onboarding process."
                    features={[
                      "One-click widget creation",
                      "Guided customization wizard",
                      "Works with all major LLMs",
                      "Live in under 5 minutes",
                    ]}
                    extraFeatures={[
                      "No coding required",
                      "Full branding control",
                      "A/B testing support",
                    ]}
                  />
                </Suspense>
              </AnimatedSection>
            </div>

            {/* Additional features grid */}
            <AnimatedSection delay={400}>
              <div className="grid md:grid-cols-3 gap-8 mt-8">
                <div className="glass rounded-2xl p-6 hover:shadow-lg transition-all hover:-translate-y-1">
                  <MessageSquare className="w-8 h-8 text-primary mb-4" />
                  <h4 className="font-bold text-lg mb-2">Smart Conversations</h4>
                  <p className="text-sm text-muted-foreground">Contextual responses that feel natural and helpful</p>
                </div>

                <div className="glass rounded-2xl p-6 hover:shadow-lg transition-all hover:-translate-y-1">
                  <Shield className="w-8 h-8 text-primary mb-4" />
                  <h4 className="font-bold text-lg mb-2">Enterprise Security</h4>
                  <p className="text-sm text-muted-foreground">Bank-level encryption and data protection</p>
                </div>

                <div className="glass rounded-2xl p-6 hover:shadow-lg transition-all hover:-translate-y-1 relative overflow-hidden">
                  <div className="absolute top-2 right-2 bg-accent/20 text-accent text-xs font-semibold px-2 py-0.5 rounded-full flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    Coming Soon
                  </div>
                  <MessageSquare className="w-8 h-8 text-primary mb-4" />
                  <h4 className="font-bold text-lg mb-2">WhatsApp Integration</h4>
                  <p className="text-sm text-muted-foreground">Connect with customers on WhatsApp Business</p>
                </div>
              </div>
            </AnimatedSection>
          </div>
        </section>

        {/* Pricing Section */}
        <section id="pricing" className="py-32 px-6 relative">
          <div className="absolute inset-0 gradient-subtle" />
          <div className="relative z-10">
            <AnimatedSection>
              <Suspense
                fallback={
                  <div className="container mx-auto max-w-6xl">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      <PricingCardSkeleton />
                      <PricingCardSkeleton />
                      <PricingCardSkeleton />
                    </div>
                  </div>
                }
              >
                <PricingSection variant="homepage" />
              </Suspense>
            </AnimatedSection>
          </div>
        </section>

        {/* Testimonials Section */}
        <section id="testimonials" className="py-32 px-6">
          <div className="container mx-auto max-w-7xl">
            <AnimatedSection>
              <div className="text-center mb-20">
                <h2 className="text-5xl md:text-6xl font-bold mb-6">
                  Loved by <span className="text-gradient">Thousands</span>
                </h2>
                <p className="text-xl text-muted-foreground max-w-2xl mx-auto">See what our customers have to say</p>
              </div>
            </AnimatedSection>

            <div className="grid md:grid-cols-3 gap-8">
              <AnimatedSection animation="slide-in-left" delay={100}>
                <Suspense fallback={<TestimonialCardSkeleton />}>
                  <TestimonialCard
                    quote="ZeroHassle AI transformed our customer support. Response times dropped by 80% and satisfaction scores soared."
                    author="Sarah Johnson"
                    role="CEO"
                    company="TechStart Inc"
                  />
                </Suspense>
              </AnimatedSection>

              <AnimatedSection animation="fade-in-up" delay={200}>
                <Suspense fallback={<TestimonialCardSkeleton />}>
                  <TestimonialCard
                    quote="The setup was incredibly easy. Within 5 minutes, we had a fully functional AI assistant handling customer queries."
                    author="Michael Chen"
                    role="CTO"
                    company="GrowthCo"
                  />
                </Suspense>
              </AnimatedSection>

              <AnimatedSection animation="slide-in-right" delay={300}>
                <Suspense fallback={<TestimonialCardSkeleton />}>
                  <TestimonialCard
                    quote="Best investment we've made. The AI understands our products perfectly and provides accurate answers every time."
                    author="Emma Wilson"
                    role="Product Manager"
                    company="ScaleUp Ltd"
                  />
                </Suspense>
              </AnimatedSection>
            </div>
          </div>
        </section>

        {/* CTA Section */}
        <section className="py-32 px-6 relative overflow-hidden">
          <div className="absolute inset-0 gradient-mesh opacity-40" />
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-primary/5 to-transparent" />

          <div className="container mx-auto max-w-4xl relative z-10">
            <AnimatedSection>
              <div className="glass-strong rounded-3xl p-12 md:p-16 text-center shadow-xl">
                <h2 className="text-4xl md:text-5xl font-bold mb-6">
                  Ready to Transform Your <span className="text-gradient">Customer Support</span>?
                </h2>
                <p className="text-xl text-muted-foreground mb-4">
                  Join 500+ businesses using ZeroHassle AI to deliver exceptional customer experiences.
                </p>
                <p className="text-lg text-muted-foreground mb-10">
                  Start your <span className="text-foreground font-semibold">free 1-month trial</span> today. No credit
                  card required.
                </p>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mb-8">
                  <Button
                    size="lg"
                    className="gradient-accent text-white font-semibold px-10 py-7 text-lg shadow-glow hover:shadow-xl transition-all hover:scale-105"
                    onClick={() => (window.location.href = "/auth?mode=register")}
                  >
                    Start Free Trial
                    <ArrowRight className="ml-2 w-5 h-5" />
                  </Button>
                  <Button
                    size="lg"
                    variant="outline"
                    className="glass px-10 py-7 text-lg font-semibold hover:scale-105 transition-all"
                    onClick={() => setScheduleDemoOpen(true)}
                  >
                    Schedule a Demo
                  </Button>
                </div>

                <div className="flex items-center justify-center gap-8 text-sm text-muted-foreground">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-primary" />
                    <span>5-min setup</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <DollarSign className="w-4 h-4 text-primary" />
                    <span>Cancel anytime</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-primary" />
                    <span>500+ happy customers</span>
                  </div>
                </div>
              </div>
            </AnimatedSection>

            {/* Contact Form */}
            <AnimatedSection delay={200}>
              <div id="contact" className="mt-20">
                <p className="text-center text-muted-foreground mb-8 text-lg">Have questions? We're here to help.</p>
                <Suspense fallback={<ContactFormSkeleton />}>
                  <ContactForm />
                </Suspense>
              </div>
            </AnimatedSection>
          </div>
        </section>

        {/* Footer */}
        <footer className="relative py-16 border-t border-border/50 bg-background/50">
          <div className="container mx-auto px-6 max-w-6xl">
            {/* Top Section - Brand & Navigation */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 mb-12">
              {/* Brand Column */}
              <div className="lg:col-span-4 space-y-4">
                <div className="flex items-center gap-2">
                  <ZeroHassleLogo className="w-8 h-8" />
                  <span className="text-xl font-bold text-foreground">ZeroHassle</span>
                </div>
                <p className="text-sm text-muted-foreground leading-relaxed max-w-xs">
                  AI-powered customer support for websites and e-commerce. Train in minutes, deploy in seconds.
                </p>
                <p className="text-xs text-muted-foreground/80">
                  Part of the Interactivated Holding Group
                </p>
              </div>

              {/* Quick Links */}
              <div className="lg:col-span-2">
                <h4 className="font-semibold text-foreground text-sm uppercase tracking-wider mb-4">Product</h4>
                <ul className="space-y-3 text-sm">
                  <li><a href="#features" className="text-muted-foreground hover:text-foreground transition-colors">Features</a></li>
                  <li><a href="#pricing" className="text-muted-foreground hover:text-foreground transition-colors">Pricing</a></li>
                  <li><a href="#how-it-works" className="text-muted-foreground hover:text-foreground transition-colors">How It Works</a></li>
                  <li><a href="#contact" className="text-muted-foreground hover:text-foreground transition-colors">Contact</a></li>
                </ul>
              </div>

              {/* Legal Entity */}
              <div className="lg:col-span-3">
                <h4 className="font-semibold text-foreground text-sm uppercase tracking-wider mb-4">Legal Entity</h4>
                <div className="text-sm text-muted-foreground space-y-1">
                  <p className="font-medium text-foreground/90">ZeroHassle OÜ</p>
                  <p>Kotkapoja tn 2a-10, 10615</p>
                  <p>Tallinn, Harju maakond</p>
                  <p>Estonia</p>
                  <p className="pt-2 text-xs text-muted-foreground/80">Reg. No: 17254035</p>
                </div>
              </div>

              {/* Holding Company */}
              <div className="lg:col-span-3">
                <h4 className="font-semibold text-foreground text-sm uppercase tracking-wider mb-4">Holding Company</h4>
                <div className="text-sm text-muted-foreground space-y-1">
                  <p className="font-medium text-foreground/90">Interactivated Holding</p>
                  <p>Leonard Springerlaan 35</p>
                  <p>9727 KB Groningen</p>
                  <p>The Netherlands</p>
                </div>
              </div>
            </div>

            {/* Bottom Section - Copyright & Legal Links */}
            <div className="border-t border-border/50 pt-8">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                <p className="text-muted-foreground/80 text-sm">
                  © {new Date().getFullYear()} ZeroHassle OÜ. All rights reserved.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-6 text-sm">
                  <a href="/privacy" className="text-muted-foreground hover:text-foreground transition-colors">Privacy Policy</a>
                  <a href="/terms" className="text-muted-foreground hover:text-foreground transition-colors">Terms &amp; Conditions</a>
                  <a href="/mental-health-addendum" className="text-muted-foreground hover:text-foreground transition-colors">Mental Health Addendum</a>
                  <a href="/client-configuration-checklist" className="text-muted-foreground hover:text-foreground transition-colors">Config Checklist</a>
                  <button 
                    onClick={() => { localStorage.removeItem('zerohassle_cookie_consent'); window.location.reload(); }}
                    className="text-muted-foreground hover:text-foreground transition-colors"
                  >
                    Cookie Settings
                  </button>
                </div>
              </div>
            </div>
          </div>
        </footer>
      </div>

      {/* AI Chat Widget - Lazy loaded for performance - Outside contain wrapper for fixed positioning */}
      <Suspense fallback={null}>
        <ChatWidget
          {...(widgetConfig ? {
            widgetId: widgetConfig.widgetId,
            widgetVariant: widgetConfig.widgetVariant,
            primaryColor: widgetConfig.primaryColor,
            widgetTitle: widgetConfig.widgetTitle,
            welcomeMessage: widgetConfig.welcomeMessage,
            greeting: widgetConfig.greeting,
            position: widgetConfig.position,
            widgetFont: widgetConfig.widgetFont,
            quickHelpTiles: widgetConfig.quickHelpTiles,
            ticketsEnabled: widgetConfig.ticketsEnabled,
            multiChatEnabled: widgetConfig.multiChatEnabled,
          } : {})}
        />
      </Suspense>

      {/* HubSpot Meeting Scheduler Dialog */}
      <Dialog open={scheduleDemoOpen} onOpenChange={setScheduleDemoOpen}>
        <DialogContent className="max-w-2xl h-[700px] p-0 flex flex-col">
          <DialogHeader className="px-6 pt-6 pb-2 flex-shrink-0">
            <DialogTitle>Schedule a Demo</DialogTitle>
          </DialogHeader>
          <div className="flex-1 px-6 pb-6">
            <iframe
              src="https://meetings.hubspot.com/roy117/zerohassle"
              className="w-full h-full border-0 rounded-lg"
              title="Schedule a Demo"
            />
          </div>
        </DialogContent>
      </Dialog>

      {/* Live Demo Dialog */}
      <Dialog open={liveDemoOpen} onOpenChange={setLiveDemoOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Live Demo</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col items-center justify-center py-12 space-y-6">
            <div className="w-full aspect-video bg-muted rounded-lg flex items-center justify-center">
              <Play className="w-16 h-16 text-muted-foreground" />
            </div>
            <p className="text-xl font-semibold text-center">New demo coming soon</p>
          </div>
        </DialogContent>
      </Dialog>

      {/* Admin Onboarding Flow Preview Dialog */}
      {isAdmin && (
        <Dialog open={onboardingPreviewOpen} onOpenChange={setOnboardingPreviewOpen}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto p-0">
            <DialogHeader className="px-6 pt-6 pb-0">
              <DialogTitle className="flex items-center gap-2">
                <Rocket className="w-5 h-5 text-primary" />
                Onboarding Flow Preview
              </DialogTitle>
              <p className="text-sm text-muted-foreground mt-1">
                This is the onboarding experience new users see when signing up.
              </p>
            </DialogHeader>
            <WelcomeOnboarding
              skipWelcome
              isCreating={onboardingPreviewCreating}
              userName="Admin Preview"
              onCreateWidget={async (domain, _industry, variant, _methods) => {
                setOnboardingPreviewCreating(true);
                await new Promise(r => setTimeout(r, 1200));
                setOnboardingPreviewCreating(false);
                setOnboardingPreviewOpen(false);
                toast.success(`Preview complete! Domain: ${domain}, Style: ${variant || "bubble"}`);
              }}
            />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
};

export default Index;

