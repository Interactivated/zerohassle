import { useState } from "react";
import { invokeWithSession } from "@/utils/widgetSupabaseClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ArrowLeft, Send, Loader2 } from "lucide-react";
import { useToast } from "@/components/ui/use-toast";

interface TicketCreationFormProps {
  conversationId?: string;
  widgetId?: string;
  visitorSessionId?: string;
  onBack: () => void;
  onSuccess?: () => void;
}

export const TicketCreationForm = ({
  conversationId,
  widgetId,
  visitorSessionId,
  onBack,
  onSuccess,
}: TicketCreationFormProps) => {
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<"low" | "medium" | "high" | "urgent">("medium");
  const [visitorEmail, setVisitorEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { toast } = useToast();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!subject.trim() || !description.trim()) {
      toast({
        title: "Missing fields",
        description: "Please fill in subject and description",
        variant: "destructive",
      });
      return;
    }

    if (!visitorEmail.trim()) {
      toast({
        title: "Email required",
        description: "Please provide your email address so we can update you on your ticket",
        variant: "destructive",
      });
      return;
    }

    // Basic email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(visitorEmail.trim())) {
      toast({
        title: "Invalid email",
        description: "Please enter a valid email address",
        variant: "destructive",
      });
      return;
    }

    setIsSubmitting(true);

    try {
      // Use invokeWithSession to include cryptographic session token headers
      const { data, error } = await invokeWithSession('create-support-ticket', {
        body: {
          widgetId,
          conversationId,
          subject: subject.trim(),
          description: description.trim(),
          priority,
          visitorEmail: visitorEmail.trim() || undefined,
        }
      });

      if (error) throw error;
      if (!data?.ticket) throw new Error("Failed to create ticket");

      toast({
        title: "✅ Ticket Created",
        description: `Your ticket ${data.ticket.ticket_number} has been submitted`,
      });

      onSuccess?.();
      onBack();
    } catch (error) {
      console.error("Error creating ticket:", error);
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to create ticket",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="p-4 bg-white h-full">
      <div className="flex items-center gap-2 mb-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={onBack}
          className="h-8 w-8 p-0 text-gray-700 hover:bg-gray-200"
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <h3 className="font-semibold text-lg text-gray-900">Create Support Ticket</h3>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="subject" className="text-gray-700">Subject *</Label>
          <Input
            id="subject"
            placeholder="Brief summary of your issue"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            required
            className="bg-white border-gray-300 text-gray-900 placeholder:text-gray-400"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="description" className="text-gray-700">Description *</Label>
          <Textarea
            id="description"
            placeholder="Please describe your issue in detail..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={4}
            required
            className="bg-white border-gray-300 text-gray-900 placeholder:text-gray-400"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="priority" className="text-gray-700">Priority</Label>
          <Select value={priority} onValueChange={(value) => setPriority(value as typeof priority)}>
            <SelectTrigger className="bg-white border-gray-300 text-gray-900">
              <SelectValue placeholder="Select priority" />
            </SelectTrigger>
            <SelectContent className="bg-white border-gray-200">
              <SelectItem value="low" className="text-gray-700">Low</SelectItem>
              <SelectItem value="medium" className="text-gray-700">Medium</SelectItem>
              <SelectItem value="high" className="text-gray-700">High</SelectItem>
              <SelectItem value="urgent" className="text-gray-700">Urgent</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="email" className="text-gray-700">Your Email *</Label>
          <Input
            id="email"
            type="email"
            placeholder="your@email.com"
            value={visitorEmail}
            onChange={(e) => setVisitorEmail(e.target.value)}
            required
            className="bg-white border-gray-300 text-gray-900 placeholder:text-gray-400"
          />
          <p className="text-xs text-gray-500">
            Required - We'll send updates about your ticket to this email
          </p>
        </div>

        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Creating...
            </>
          ) : (
            <>
              <Send className="h-4 w-4 mr-2" />
              Submit Ticket
            </>
          )}
        </Button>
      </form>
    </div>
  );
};