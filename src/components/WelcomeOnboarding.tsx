import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  MessageSquare,
  Sparkles,
  Globe,
  Zap,
  ArrowRight,
  CheckCircle2,
  Rocket,
  Bot,
  Users,
  HeadphonesIcon,
  Factory,
  Palette,
  Database,
  FileText,
  Search,
  Upload,
  FolderOpen,
  ClipboardList,
  ChevronLeft,
  ChevronRight,
  Plus,
  X,
  ShieldCheck,
} from "lucide-react";
import { ZeroHassleLogo } from "@/components/ZeroHassleLogo";
import { INDUSTRY_TEMPLATES } from "@/lib/industryTemplates";

interface WelcomeOnboardingProps {
  onCreateWidget: (domain: string, industryTemplateId?: string, widgetVariant?: string, trainingMethods?: string[], whitelistedDomains?: string[]) => Promise<void>;
  isCreating: boolean;
  userName?: string;
  /** If true, skips the welcome splash (useful for admin preview) */
  skipWelcome?: boolean;
  /** If true, the final step shows a "Close Preview" button instead of "Create My Widget" and skips widget creation */
  isPreview?: boolean;
}

type Step = "welcome" | "industry" | "style" | "business" | "whitelist" | "training" | "ready";

const WIDGET_STYLES = [
  {
    id: "bubble",
    label: "Bubble",
    description: "Classic floating chat bubble — unobtrusive and familiar",
    preview: "💬",
  },
  {
    id: "pill",
    label: "Pill",
    description: "Sleek pill-shaped launcher with label text",
    preview: "💊",
  },
  {
    id: "text-bar",
    label: "Text Bar",
    description: "Inline horizontal bar with a call-to-action",
    preview: "📌",
  },
  {
    id: "dark-minimal",
    label: "Dark Minimal",
    description: "Dark-themed, minimal design for modern sites",
    preview: "🌙",
  },
];

const TRAINING_METHODS = [
  {
    id: "google-drive",
    label: "Google Drive",
    description: "Sync documents from your Google Drive folder automatically",
    icon: FolderOpen,
    color: "text-blue-500",
  },
  {
    id: "knowledge",
    label: "Upload CSV",
    description: "Upload a product catalogue or knowledge base as a CSV file",
    icon: Upload,
    color: "text-green-500",
  },
  {
    id: "paste",
    label: "Copy & Paste",
    description: "Paste FAQs, product info, or any text directly into the training field",
    icon: ClipboardList,
    color: "text-orange-500",
  },
  {
    id: "crawl",
    label: "Crawl Website",
    description: "Let our AI crawl your website and learn from your existing content",
    icon: Search,
    color: "text-purple-500",
  },
];

const features = [
  { icon: Bot, title: "AI-Powered Support", description: "Intelligent chatbot trained on your content" },
  { icon: HeadphonesIcon, title: "Live Chat", description: "Seamlessly hand off to human agents" },
  { icon: Users, title: "Ticketing System", description: "Track and resolve customer issues" },
];

const STEP_ORDER: Step[] = ["welcome", "industry", "style", "business", "whitelist", "training", "ready"];

type NonWelcomeStep = Exclude<Step, "welcome">;

function StepIndicator({ current }: { current: NonWelcomeStep }) {
  const steps = STEP_ORDER.filter((s): s is NonWelcomeStep => s !== "welcome");
  const currentIdx = steps.indexOf(current);
  if (currentIdx < 0) return null;
  return (
    <div className="flex items-center justify-center gap-1.5 mb-6">
      {steps.map((s, i) => (
        <div
          key={s}
          className={`h-1.5 rounded-full transition-all duration-300 ${
            i <= currentIdx ? "w-6 bg-primary" : "w-3 bg-muted-foreground/30"
          }`}
        />
      ))}
    </div>
  );
}

export function WelcomeOnboarding({ onCreateWidget, isCreating, userName, skipWelcome, isPreview }: WelcomeOnboardingProps) {
  const [step, setStep] = useState<Step>(skipWelcome ? "industry" : "welcome");
  const [selectedIndustry, setSelectedIndustry] = useState("");
  const [selectedStyle, setSelectedStyle] = useState("bubble");
  const [domain, setDomain] = useState("");
  const [domainError, setDomainError] = useState("");
  const [whitelistDomains, setWhitelistDomains] = useState<string[]>([]);
  const [whitelistInput, setWhitelistInput] = useState("");
  const [whitelistInputError, setWhitelistInputError] = useState("");
  const [selectedTrainingMethods, setSelectedTrainingMethods] = useState<string[]>([]);

  const displayName = userName?.split("@")[0] || userName?.split(" ")[0] || "there";

  const validateDomain = (value: string): boolean => {
    if (!value.trim()) {
      setDomainError("Please enter your website domain");
      return false;
    }
    const domainPattern = /^[a-zA-Z0-9][a-zA-Z0-9-]*[a-zA-Z0-9]*\.([a-zA-Z]{2,}|[a-zA-Z0-9-]+\.[a-zA-Z]{2,})$/;
    if (!domainPattern.test(value.replace(/^(https?:\/\/)?(www\.)?/, "").split("/")[0])) {
      setDomainError("Please enter a valid domain (e.g., example.com)");
      return false;
    }
    setDomainError("");
    return true;
  };

  const cleanDomainValue = (v: string) =>
    v.replace(/^(https?:\/\/)?(www\.)?/, "").split("/")[0].toLowerCase().trim();

  const addWhitelistDomain = (value: string) => {
    const clean = cleanDomainValue(value);
    if (!clean) return;
    const domainPattern = /^[a-zA-Z0-9][a-zA-Z0-9-]*[a-zA-Z0-9]*\.([a-zA-Z]{2,}|[a-zA-Z0-9-]+\.[a-zA-Z]{2,})$/;
    if (!domainPattern.test(clean)) {
      setWhitelistInputError("Please enter a valid domain (e.g., example.com)");
      return;
    }
    if (whitelistDomains.includes(clean)) {
      setWhitelistInputError("This domain is already in the list");
      return;
    }
    setWhitelistDomains(prev => [...prev, clean]);
    setWhitelistInput("");
    setWhitelistInputError("");
  };

  const removeWhitelistDomain = (d: string) =>
    setWhitelistDomains(prev => prev.filter(x => x !== d));

  const handleWhitelistContinue = () => {
    // Auto-add typed input if non-empty
    if (whitelistInput.trim()) {
      addWhitelistDomain(whitelistInput);
      if (whitelistInputError) return;
    }
    goNext();
  };

  const toggleTrainingMethod = (id: string) => {
    setSelectedTrainingMethods(prev =>
      prev.includes(id) ? prev.filter(m => m !== id) : [...prev, id]
    );
  };

  const goNext = () => {
    const idx = STEP_ORDER.indexOf(step);
    if (idx < STEP_ORDER.length - 1) setStep(STEP_ORDER[idx + 1]);
  };

  const goBack = () => {
    const idx = STEP_ORDER.indexOf(step);
    if (idx > 0) {
      const prev = STEP_ORDER[idx - 1];
      setStep(skipWelcome && prev === "welcome" ? "industry" : prev);
    }
  };

  // Pre-fill whitelist with main domain when transitioning from business step
  const handleBusinessContinue = () => {
    const clean = domain.replace(/^(https?:\/\/)?(www\.)?/, "").split("/")[0];
    if (validateDomain(clean)) {
      // Pre-populate whitelist with main domain if not already there
      setWhitelistDomains(prev => prev.includes(clean) ? prev : [clean, ...prev]);
      goNext();
    }
  };

  const handleFinish = async () => {
    if (isPreview) {
      await onCreateWidget("preview.example.com");
      return;
    }
    const cleanDomain = domain.replace(/^(https?:\/\/)?(www\.)?/, "").split("/")[0];
    if (!validateDomain(cleanDomain)) return;
    await onCreateWidget(cleanDomain, selectedIndustry || undefined, selectedStyle, selectedTrainingMethods, whitelistDomains);
  };

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-2 sm:p-4">
      <AnimatePresence mode="wait">
        {/* ─── STEP: WELCOME ─── */}
        {step === "welcome" && (
          <motion.div
            key="welcome"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.35 }}
            className="max-w-2xl w-full"
          >
            <Card className="border-0 shadow-2xl bg-gradient-to-br from-card via-card to-card/80 overflow-hidden">
              <CardContent className="p-8 md:p-12">
                <div className="text-center mb-8">
                  <motion.div
                    className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary/10 mb-6"
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ delay: 0.2, type: "spring", stiffness: 200 }}
                  >
                    <Sparkles className="w-8 h-8 text-primary" />
                  </motion.div>
                  <motion.h1 className="text-3xl md:text-4xl font-bold mb-3" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }}>
                    Welcome, {displayName}! 👋
                  </motion.h1>
                  <motion.p className="text-lg text-muted-foreground max-w-md mx-auto" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 }}>
                    You're about to supercharge your customer support with AI. Let's get your first widget set up in under 2 minutes.
                  </motion.p>
                </div>
                <motion.div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }}>
                  {features.map((feature, i) => (
                    <motion.div
                      key={feature.title}
                      className="flex flex-col items-center text-center p-4 rounded-xl bg-muted/50 border border-border/50"
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.5 + i * 0.1 }}
                    >
                      <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center mb-3">
                        <feature.icon className="w-5 h-5 text-primary" />
                      </div>
                      <h3 className="font-semibold text-sm mb-1">{feature.title}</h3>
                      <p className="text-xs text-muted-foreground">{feature.description}</p>
                    </motion.div>
                  ))}
                </motion.div>
                <motion.div className="flex justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.8 }}>
                  <Button size="lg" onClick={goNext} className="gap-2 px-8 text-base font-semibold">
                    <Rocket className="w-5 h-5" />
                    Get Started
                    <ArrowRight className="w-4 h-4 ml-1" />
                  </Button>
                </motion.div>
                <motion.p className="text-center text-xs text-muted-foreground mt-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.9 }}>
                  <Zap className="w-3 h-3 inline mr-1" />
                  Takes less than 2 minutes
                </motion.p>
              </CardContent>
            </Card>
          </motion.div>
        )}

        {/* ─── STEP: INDUSTRY ─── */}
        {step === "industry" && (
          <motion.div
            key="industry"
            initial={{ opacity: 0, x: 40 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -40 }}
            transition={{ duration: 0.35 }}
            className="max-w-2xl w-full px-1"
          >
            <Card className="border-0 shadow-2xl overflow-hidden">
              <CardContent className="p-5 sm:p-8">
                <StepIndicator current="industry" />
                <div className="text-center mb-6">
                  <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary/10 mb-4">
                    <Factory className="w-6 h-6 text-primary" />
                  </div>
                  <h2 className="text-xl sm:text-2xl font-bold mb-1">Tell us about your industry</h2>
                  <p className="text-sm text-muted-foreground">
                    We'll pre-configure the AI with industry-specific knowledge, tone, and compliance guidelines.
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-72 overflow-y-auto pr-1">
                  {INDUSTRY_TEMPLATES.map(t => (
                    <button
                      key={t.id}
                      onClick={() => setSelectedIndustry(t.id)}
                      className={`text-left px-3 py-2.5 rounded-lg border text-sm font-medium transition-all ${
                        selectedIndustry === t.id
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border hover:border-primary/50 hover:bg-muted/50"
                      }`}
                    >
                      {selectedIndustry === t.id && <CheckCircle2 className="w-3 h-3 inline mr-1" />}
                      {t.label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground mt-3 text-center">
                  Optional — you can skip this and configure it later.
                </p>
                <div className="flex gap-2 mt-5">
                  {!skipWelcome && (
                    <Button variant="ghost" onClick={goBack} className="flex-1">
                      <ChevronLeft className="w-4 h-4 mr-1" /> Back
                    </Button>
                  )}
                  <Button onClick={goNext} className="flex-1 gap-1">
                    Continue <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        )}

        {/* ─── STEP: WIDGET STYLE ─── */}
        {step === "style" && (
          <motion.div
            key="style"
            initial={{ opacity: 0, x: 40 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -40 }}
            transition={{ duration: 0.35 }}
            className="max-w-xl w-full px-1"
          >
            <Card className="border-0 shadow-2xl overflow-hidden">
              <CardContent className="p-5 sm:p-8">
                <StepIndicator current="style" />
                <div className="text-center mb-6">
                  <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary/10 mb-4">
                    <Palette className="w-6 h-6 text-primary" />
                  </div>
                  <h2 className="text-xl sm:text-2xl font-bold mb-1">Choose a widget style</h2>
                  <p className="text-sm text-muted-foreground">
                    Pick the launcher style that fits your website's look and feel. You can change this anytime.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {WIDGET_STYLES.map(style => (
                    <button
                      key={style.id}
                      onClick={() => setSelectedStyle(style.id)}
                      className={`flex items-start gap-3 p-4 rounded-xl border text-left transition-all ${
                        selectedStyle === style.id
                          ? "border-primary bg-primary/10 ring-2 ring-primary/30"
                          : "border-border hover:border-primary/40 hover:bg-muted/50"
                      }`}
                    >
                      <span className="text-2xl mt-0.5">{style.preview}</span>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm">{style.label}</span>
                          {selectedStyle === style.id && (
                            <Badge variant="secondary" className="text-xs py-0">Selected</Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">{style.description}</p>
                      </div>
                    </button>
                  ))}
                </div>
                <div className="flex gap-2 mt-5">
                  <Button variant="ghost" onClick={goBack} className="flex-1">
                    <ChevronLeft className="w-4 h-4 mr-1" /> Back
                  </Button>
                  <Button onClick={goNext} className="flex-1 gap-1">
                    Continue <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        )}

        {/* ─── STEP: BUSINESS INFO ─── */}
        {step === "business" && (
          <motion.div
            key="business"
            initial={{ opacity: 0, x: 40 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -40 }}
            transition={{ duration: 0.35 }}
            className="max-w-lg w-full px-1"
          >
            <Card className="border-0 shadow-2xl overflow-hidden">
              <CardContent className="p-5 sm:p-8">
                <StepIndicator current="business" />
                <div className="text-center mb-6">
                  <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary/10 mb-4">
                    <Globe className="w-6 h-6 text-primary" />
                  </div>
                  <h2 className="text-xl sm:text-2xl font-bold mb-1">Tell us about your business</h2>
                  <p className="text-sm text-muted-foreground">
                    Enter your website domain so we can configure the widget and begin learning about your business.
                  </p>
                </div>
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="domain" className="text-sm font-medium">
                      Website Domain *
                    </Label>
                    <Input
                      id="domain"
                      type="text"
                      placeholder="example.com"
                      value={domain}
                      onChange={e => {
                        setDomain(e.target.value);
                        if (domainError) setDomainError("");
                      }}
                      className={`h-12 text-base ${domainError ? "border-destructive" : ""}`}
                      autoFocus
                    />
                    {domainError && <p className="text-sm text-destructive">{domainError}</p>}
                    <p className="text-xs text-muted-foreground">
                      Don't worry — you can add more domains or change this later.
                    </p>
                  </div>
                </div>
                <div className="flex gap-2 mt-6">
                  <Button variant="ghost" onClick={goBack} className="flex-1">
                    <ChevronLeft className="w-4 h-4 mr-1" /> Back
                  </Button>
                  <Button
                    onClick={handleBusinessContinue}
                    className="flex-1 gap-1"
                  >
                    Continue <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        )}

        {/* ─── STEP: WHITELIST ─── */}
        {step === "whitelist" && (
          <motion.div
            key="whitelist"
            initial={{ opacity: 0, x: 40 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -40 }}
            transition={{ duration: 0.35 }}
            className="max-w-lg w-full px-1"
          >
            <Card className="border-0 shadow-2xl overflow-hidden">
              <CardContent className="p-5 sm:p-8">
                <StepIndicator current="whitelist" />
                <div className="text-center mb-6">
                  <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary/10 mb-4">
                    <ShieldCheck className="w-6 h-6 text-primary" />
                  </div>
                  <h2 className="text-xl sm:text-2xl font-bold mb-1">Which domains should have access?</h2>
                  <p className="text-sm text-muted-foreground">
                    Only whitelisted domains can load your widget. Your main domain has been added automatically — add any others below.
                  </p>
                </div>

                {/* Existing whitelist tags */}
                {whitelistDomains.length > 0 && (
                  <div className="flex flex-wrap gap-2 mb-3">
                    {whitelistDomains.map(d => (
                      <span
                        key={d}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary/10 border border-primary/30 text-sm font-medium text-primary"
                      >
                        <Globe className="w-3 h-3" />
                        {d}
                        {d !== domain.replace(/^(https?:\/\/)?(www\.)?/, "").split("/")[0] && (
                          <button
                            onClick={() => removeWhitelistDomain(d)}
                            className="ml-0.5 hover:text-destructive transition-colors"
                            aria-label={`Remove ${d}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                )}

                {/* Add new domain input */}
                <div className="flex gap-2">
                  <div className="flex-1 space-y-1">
                    <Input
                      type="text"
                      placeholder="staging.example.com"
                      value={whitelistInput}
                      onChange={e => {
                        setWhitelistInput(e.target.value);
                        if (whitelistInputError) setWhitelistInputError("");
                      }}
                      onKeyDown={e => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addWhitelistDomain(whitelistInput);
                        }
                      }}
                      className={`h-10 ${whitelistInputError ? "border-destructive" : ""}`}
                    />
                    {whitelistInputError && (
                      <p className="text-xs text-destructive">{whitelistInputError}</p>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-10 w-10 flex-shrink-0"
                    onClick={() => addWhitelistDomain(whitelistInput)}
                    disabled={!whitelistInput.trim()}
                  >
                    <Plus className="w-4 h-4" />
                  </Button>
                </div>

                <p className="text-xs text-muted-foreground mt-3">
                  💡 You can always whitelist additional URLs later in your widget settings. Common extras: staging, app subdomains, or preview environments.
                </p>

                <div className="flex gap-2 mt-5">
                  <Button variant="ghost" onClick={goBack} className="flex-1">
                    <ChevronLeft className="w-4 h-4 mr-1" /> Back
                  </Button>
                  <Button onClick={handleWhitelistContinue} className="flex-1 gap-1">
                    Continue <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        )}

        {/* ─── STEP: TRAINING ─── */}
        {step === "training" && (
          <motion.div
            key="training"
            initial={{ opacity: 0, x: 40 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -40 }}
            transition={{ duration: 0.35 }}
            className="max-w-xl w-full px-1"
          >
            <Card className="border-0 shadow-2xl overflow-hidden">
              <CardContent className="p-5 sm:p-8">
                <StepIndicator current="training" />
                <div className="text-center mb-6">
                  <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary/10 mb-4">
                    <Database className="w-6 h-6 text-primary" />
                  </div>
                  <h2 className="text-xl sm:text-2xl font-bold mb-1">How do you want to train the widget?</h2>
                  <p className="text-sm text-muted-foreground">
                    Select one or more methods — you can use any combination to build the best knowledge base.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {TRAINING_METHODS.map(method => {
                    const isSelected = selectedTrainingMethods.includes(method.id);
                    return (
                      <button
                        key={method.id}
                        onClick={() => toggleTrainingMethod(method.id)}
                        className={`flex items-start gap-3 p-4 rounded-xl border text-left transition-all ${
                          isSelected
                            ? "border-primary bg-primary/10 ring-2 ring-primary/30"
                            : "border-border hover:border-primary/40 hover:bg-muted/50"
                        }`}
                      >
                        <method.icon className={`w-5 h-5 mt-0.5 flex-shrink-0 ${isSelected ? "text-primary" : method.color}`} />
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm">{method.label}</span>
                            {isSelected && (
                              <CheckCircle2 className="w-3.5 h-3.5 text-primary" />
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">{method.description}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-muted-foreground mt-3 text-center">
                  Optional — you can always add training data after setup.
                </p>
                <div className="flex gap-2 mt-5">
                  <Button variant="ghost" onClick={goBack} className="flex-1">
                    <ChevronLeft className="w-4 h-4 mr-1" /> Back
                  </Button>
                  <Button onClick={goNext} className="flex-1 gap-1">
                    Continue <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        )}

        {/* ─── STEP: READY ─── */}
        {step === "ready" && (
          <motion.div
            key="ready"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ duration: 0.35 }}
            className="max-w-lg w-full px-1"
          >
            <Card className="border-0 shadow-2xl overflow-hidden">
              <CardContent className="p-5 sm:p-8">
                <StepIndicator current="ready" />
                <div className="text-center mb-6">
                  <motion.div
                    className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary/10 mb-4"
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ type: "spring", stiffness: 200 }}
                  >
                    <Rocket className="w-8 h-8 text-primary" />
                  </motion.div>
                  <h2 className="text-xl sm:text-2xl font-bold mb-1">You're all set!</h2>
                  <p className="text-sm text-muted-foreground">
                    Here's a summary of what we'll create for you.
                  </p>
                </div>

                {/* Summary */}
                <div className="space-y-3 mb-6">
                  <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/50 border border-border/50">
                    <Globe className="w-4 h-4 text-primary flex-shrink-0" />
                    <div>
                      <p className="text-xs text-muted-foreground">Website</p>
                      <p className="text-sm font-medium">{domain}</p>
                    </div>
                  </div>
                  {selectedIndustry && (
                    <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/50 border border-border/50">
                      <Factory className="w-4 h-4 text-primary flex-shrink-0" />
                      <div>
                        <p className="text-xs text-muted-foreground">Industry</p>
                        <p className="text-sm font-medium">
                          {INDUSTRY_TEMPLATES.find(t => t.id === selectedIndustry)?.label || selectedIndustry}
                        </p>
                      </div>
                    </div>
                  )}
                  <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/50 border border-border/50">
                    <Palette className="w-4 h-4 text-primary flex-shrink-0" />
                    <div>
                      <p className="text-xs text-muted-foreground">Widget Style</p>
                      <p className="text-sm font-medium">
                        {WIDGET_STYLES.find(s => s.id === selectedStyle)?.label || selectedStyle}
                      </p>
                    </div>
                  </div>
                  {whitelistDomains.length > 0 && (
                    <div className="flex items-start gap-3 p-3 rounded-lg bg-muted/50 border border-border/50">
                      <ShieldCheck className="w-4 h-4 text-primary flex-shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs text-muted-foreground">Whitelisted domains</p>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {whitelistDomains.map(d => (
                            <Badge key={d} variant="secondary" className="text-xs">{d}</Badge>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                  {selectedTrainingMethods.length > 0 && (
                    <div className="flex items-start gap-3 p-3 rounded-lg bg-muted/50 border border-border/50">
                      <Database className="w-4 h-4 text-primary flex-shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs text-muted-foreground">Training methods planned</p>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {selectedTrainingMethods.map(m => (
                            <Badge key={m} variant="secondary" className="text-xs">
                              {TRAINING_METHODS.find(t => t.id === m)?.label}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex gap-2">
                  <Button variant="ghost" onClick={goBack} className="flex-1" disabled={isCreating}>
                    <ChevronLeft className="w-4 h-4 mr-1" /> Back
                  </Button>
                  <Button
                    onClick={handleFinish}
                    className="flex-1 gap-2 h-12 font-semibold"
                    disabled={isCreating}
                  >
                    {isPreview ? (
                      <>
                        <CheckCircle2 className="w-5 h-5" />
                        Close Preview
                      </>
                    ) : isCreating ? (
                      <>
                        <motion.div animate={{ rotate: 360 }} transition={{ duration: 1, repeat: Infinity, ease: "linear" }}>
                          <Sparkles className="w-5 h-5" />
                        </motion.div>
                        Creating widget...
                      </>
                    ) : (
                      <>
                        <MessageSquare className="w-5 h-5" />
                        Create My Widget
                      </>
                    )}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
