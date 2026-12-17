export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      admin_audit_log: {
        Row: {
          action_description: string
          action_type: string
          admin_user_id: string
          created_at: string
          id: string
          ip_address: string | null
          metadata: Json | null
          target_id: string | null
          target_table: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          action_description: string
          action_type: string
          admin_user_id: string
          created_at?: string
          id?: string
          ip_address?: string | null
          metadata?: Json | null
          target_id?: string | null
          target_table?: string | null
          user_agent?: string | null
        }
        Update: {
          action_description?: string
          action_type?: string
          admin_user_id?: string
          created_at?: string
          id?: string
          ip_address?: string | null
          metadata?: Json | null
          target_id?: string | null
          target_table?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
      agent_notification_preferences: {
        Row: {
          bundle_interval_minutes: number | null
          bundle_notifications: boolean | null
          created_at: string
          daily_recap_hour: number | null
          daily_recap_timezone: string | null
          email_daily_recap: boolean | null
          email_enabled: boolean | null
          email_human_support_requests: boolean | null
          id: string
          notify_first_message_only: boolean | null
          quiet_hours_enabled: boolean | null
          quiet_hours_end: string | null
          quiet_hours_start: string | null
          quiet_hours_timezone: string | null
          sms_enabled: boolean
          sms_new_messages: boolean
          sms_new_requests: boolean
          sms_phone_number: string | null
          sms_ticket_updates: boolean
          updated_at: string
          user_id: string
          whatsapp_enabled: boolean
          whatsapp_new_messages: boolean
          whatsapp_new_requests: boolean
          whatsapp_phone_number: string | null
          whatsapp_ticket_updates: boolean
          widget_id: string | null
        }
        ComputedFields: never
        Insert: {
          bundle_interval_minutes?: number | null
          bundle_notifications?: boolean | null
          created_at?: string
          daily_recap_hour?: number | null
          daily_recap_timezone?: string | null
          email_daily_recap?: boolean | null
          email_enabled?: boolean | null
          email_human_support_requests?: boolean | null
          id?: string
          notify_first_message_only?: boolean | null
          quiet_hours_enabled?: boolean | null
          quiet_hours_end?: string | null
          quiet_hours_start?: string | null
          quiet_hours_timezone?: string | null
          sms_enabled?: boolean
          sms_new_messages?: boolean
          sms_new_requests?: boolean
          sms_phone_number?: string | null
          sms_ticket_updates?: boolean
          updated_at?: string
          user_id: string
          whatsapp_enabled?: boolean
          whatsapp_new_messages?: boolean
          whatsapp_new_requests?: boolean
          whatsapp_phone_number?: string | null
          whatsapp_ticket_updates?: boolean
          widget_id?: string | null
        }
        Update: {
          bundle_interval_minutes?: number | null
          bundle_notifications?: boolean | null
          created_at?: string
          daily_recap_hour?: number | null
          daily_recap_timezone?: string | null
          email_daily_recap?: boolean | null
          email_enabled?: boolean | null
          email_human_support_requests?: boolean | null
          id?: string
          notify_first_message_only?: boolean | null
          quiet_hours_enabled?: boolean | null
          quiet_hours_end?: string | null
          quiet_hours_start?: string | null
          quiet_hours_timezone?: string | null
          sms_enabled?: boolean
          sms_new_messages?: boolean
          sms_new_requests?: boolean
          sms_phone_number?: string | null
          sms_ticket_updates?: boolean
          updated_at?: string
          user_id?: string
          whatsapp_enabled?: boolean
          whatsapp_new_messages?: boolean
          whatsapp_new_requests?: boolean
          whatsapp_phone_number?: string | null
          whatsapp_ticket_updates?: boolean
          widget_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_notification_preferences_widget_id_fkey"
            columns: ["widget_id"]
            isOneToOne: false
            referencedRelation: "widget_configurations"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_attachments: {
        Row: {
          created_at: string | null
          file_name: string
          file_size: number
          file_type: string
          id: string
          message_id: string | null
          storage_path: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          file_name: string
          file_size: number
          file_type: string
          id?: string
          message_id?: string | null
          storage_path: string
        }
        Update: {
          created_at?: string | null
          file_name?: string
          file_size?: number
          file_type?: string
          id?: string
          message_id?: string | null
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_attachments_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "chat_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_conversations: {
        Row: {
          consent_granted_at: string | null
          consent_notice_at: string | null
          created_at: string
          human_requested: boolean
          human_requested_at: string | null
          id: string
          recap_sent_at: string | null
          source_domain: string | null
          title: string | null
          user_id: string | null
          visitor_session_id: string | null
          widget_id: string | null
        }
        ComputedFields: never
        Insert: {
          consent_granted_at?: string | null
          consent_notice_at?: string | null
          created_at?: string
          human_requested?: boolean
          human_requested_at?: string | null
          id?: string
          recap_sent_at?: string | null
          source_domain?: string | null
          title?: string | null
          user_id?: string | null
          visitor_session_id?: string | null
          widget_id?: string | null
        }
        Update: {
          consent_granted_at?: string | null
          consent_notice_at?: string | null
          created_at?: string
          human_requested?: boolean
          human_requested_at?: string | null
          id?: string
          recap_sent_at?: string | null
          source_domain?: string | null
          title?: string | null
          user_id?: string | null
          visitor_session_id?: string | null
          widget_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "chat_conversations_widget_id_fkey"
            columns: ["widget_id"]
            isOneToOne: false
            referencedRelation: "widget_configurations"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_knowledge_base: {
        Row: {
          created_at: string
          description: string
          id: string
          site: string
          type: string
          url: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description: string
          id?: string
          site: string
          type: string
          url: string
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          site?: string
          type?: string
          url?: string
        }
        Relationships: []
      }
      chat_messages: {
        Row: {
          agent_user_id: string | null
          attachment_name: string | null
          attachment_size: number | null
          attachment_type: string | null
          attachment_url: string | null
          client_message_id: string | null
          content: string
          conversation_id: string
          created_at: string
          id: string
          is_human_agent: boolean | null
          read_at: string | null
          read_by_agent: boolean | null
          reply_to_client_message_id: string | null
          role: string
        }
        ComputedFields: never
        Insert: {
          agent_user_id?: string | null
          attachment_name?: string | null
          attachment_size?: number | null
          attachment_type?: string | null
          attachment_url?: string | null
          client_message_id?: string | null
          content: string
          conversation_id: string
          created_at?: string
          id?: string
          is_human_agent?: boolean | null
          read_at?: string | null
          read_by_agent?: boolean | null
          reply_to_client_message_id?: string | null
          role: string
        }
        Update: {
          agent_user_id?: string | null
          attachment_name?: string | null
          attachment_size?: number | null
          attachment_type?: string | null
          attachment_url?: string | null
          client_message_id?: string | null
          content?: string
          conversation_id?: string
          created_at?: string
          id?: string
          is_human_agent?: boolean | null
          read_at?: string | null
          read_by_agent?: boolean | null
          reply_to_client_message_id?: string | null
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "chat_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_turns: {
        Row: {
          assistant_message_id: string | null
          attempts: number
          client_message_id: string
          conversation_id: string
          created_at: string
          error_code: string | null
          error_message: string | null
          id: string
          status: string
          updated_at: string
          widget_id: string | null
        }
        ComputedFields: never
        Insert: {
          assistant_message_id?: string | null
          attempts?: number
          client_message_id: string
          conversation_id: string
          created_at?: string
          error_code?: string | null
          error_message?: string | null
          id?: string
          status?: string
          updated_at?: string
          widget_id?: string | null
        }
        Update: {
          assistant_message_id?: string | null
          attempts?: number
          client_message_id?: string
          conversation_id?: string
          created_at?: string
          error_code?: string | null
          error_message?: string | null
          id?: string
          status?: string
          updated_at?: string
          widget_id?: string | null
        }
        Relationships: []
      }
      consent_records: {
        Row: {
          consent_type: string
          consented: boolean
          consented_at: string | null
          created_at: string | null
          id: string
          ip_address: string | null
          user_agent: string | null
          user_id: string | null
          version: string
        }
        ComputedFields: never
        Insert: {
          consent_type: string
          consented: boolean
          consented_at?: string | null
          created_at?: string | null
          id?: string
          ip_address?: string | null
          user_agent?: string | null
          user_id?: string | null
          version: string
        }
        Update: {
          consent_type?: string
          consented?: boolean
          consented_at?: string | null
          created_at?: string | null
          id?: string
          ip_address?: string | null
          user_agent?: string | null
          user_id?: string | null
          version?: string
        }
        Relationships: []
      }
      csv_knowledge_data: {
        Row: {
          content_text: string | null
          created_at: string | null
          embedding: string | null
          file_name: string
          id: string
          relevance_score: number | null
          row_data: NonNullable<Json>
          updated_at: string | null
          widget_id: string
        }
        ComputedFields: never
        Insert: {
          content_text?: string | null
          created_at?: string | null
          embedding?: string | null
          file_name: string
          id?: string
          relevance_score?: number | null
          row_data: NonNullable<Json>
          updated_at?: string | null
          widget_id: string
        }
        Update: {
          content_text?: string | null
          created_at?: string | null
          embedding?: string | null
          file_name?: string
          id?: string
          relevance_score?: number | null
          row_data?: NonNullable<Json>
          updated_at?: string | null
          widget_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "csv_knowledge_data_widget_id_fkey"
            columns: ["widget_id"]
            isOneToOne: false
            referencedRelation: "widget_configurations"
            referencedColumns: ["id"]
          },
        ]
      }
      deletion_requests: {
        Row: {
          completed_at: string | null
          created_at: string | null
          id: string
          requested_at: string | null
          scheduled_deletion_at: string
          status: string | null
          user_email: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string | null
          id?: string
          requested_at?: string | null
          scheduled_deletion_at: string
          status?: string | null
          user_email: string
          user_id?: string | null
        }
        Update: {
          completed_at?: string | null
          created_at?: string | null
          id?: string
          requested_at?: string | null
          scheduled_deletion_at?: string
          status?: string | null
          user_email?: string
          user_id?: string | null
        }
        Relationships: []
      }
      document_chunks: {
        Row: {
          chunk_index: number
          content: string
          content_summary: string | null
          created_at: string
          document_id: string
          embedding: string | null
          id: string
          metadata: Json | null
          token_count: number | null
          updated_at: string
          widget_id: string
        }
        ComputedFields: never
        Insert: {
          chunk_index?: number
          content: string
          content_summary?: string | null
          created_at?: string
          document_id: string
          embedding?: string | null
          id?: string
          metadata?: Json | null
          token_count?: number | null
          updated_at?: string
          widget_id: string
        }
        Update: {
          chunk_index?: number
          content?: string
          content_summary?: string | null
          created_at?: string
          document_id?: string
          embedding?: string | null
          id?: string
          metadata?: Json | null
          token_count?: number | null
          updated_at?: string
          widget_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_chunks_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "knowledge_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_chunks_widget_id_fkey"
            columns: ["widget_id"]
            isOneToOne: false
            referencedRelation: "widget_configurations"
            referencedColumns: ["id"]
          },
        ]
      }
      email_delivery_logs: {
        Row: {
          created_at: string
          email_type: string
          error_message: string | null
          id: string
          metadata: Json | null
          provider: string
          provider_message_id: string | null
          recipient_email: string
          sent_at: string | null
          source_function: string
          status: string
          subject: string
          user_id: string | null
          widget_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email_type: string
          error_message?: string | null
          id?: string
          metadata?: Json | null
          provider?: string
          provider_message_id?: string | null
          recipient_email: string
          sent_at?: string | null
          source_function: string
          status?: string
          subject: string
          user_id?: string | null
          widget_id?: string | null
        }
        Update: {
          created_at?: string
          email_type?: string
          error_message?: string | null
          id?: string
          metadata?: Json | null
          provider?: string
          provider_message_id?: string | null
          recipient_email?: string
          sent_at?: string | null
          source_function?: string
          status?: string
          subject?: string
          user_id?: string | null
          widget_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_delivery_logs_widget_id_fkey"
            columns: ["widget_id"]
            isOneToOne: false
            referencedRelation: "widget_configurations"
            referencedColumns: ["id"]
          },
        ]
      }
      global_settings: {
        Row: {
          created_at: string
          description: string | null
          id: string
          key: string
          updated_at: string
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          key: string
          updated_at?: string
          value?: NonNullable<Json>
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          key?: string
          updated_at?: string
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      hallucination_logs: {
        Row: {
          conversation_id: string | null
          created_at: string
          event_type: string
          id: string
          max_similarity_score: number | null
          model: string | null
          query_snippet: string | null
          rag_results_count: number
          urls_stripped_count: number
          widget_id: string
        }
        ComputedFields: never
        Insert: {
          conversation_id?: string | null
          created_at?: string
          event_type: string
          id?: string
          max_similarity_score?: number | null
          model?: string | null
          query_snippet?: string | null
          rag_results_count?: number
          urls_stripped_count?: number
          widget_id: string
        }
        Update: {
          conversation_id?: string | null
          created_at?: string
          event_type?: string
          id?: string
          max_similarity_score?: number | null
          model?: string | null
          query_snippet?: string | null
          rag_results_count?: number
          urls_stripped_count?: number
          widget_id?: string
        }
        Relationships: []
      }
      ip_whitelist: {
        Row: {
          created_at: string
          description: string | null
          enabled: boolean
          id: string
          ip_address: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          enabled?: boolean
          id?: string
          ip_address: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          enabled?: boolean
          id?: string
          ip_address?: string
          updated_at?: string
        }
        Relationships: []
      }
      knowledge_documents: {
        Row: {
          category: string | null
          content: string
          content_type: string | null
          created_at: string
          description: string | null
          drive_file_id: string | null
          embedding: string | null
          file_name: string
          id: string
          is_published: boolean | null
          source_type: string | null
          source_url: string | null
          tags: string[] | null
          updated_at: string
          video_thumbnail: string | null
          video_url: string | null
          widget_id: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          content: string
          content_type?: string | null
          created_at?: string
          description?: string | null
          drive_file_id?: string | null
          embedding?: string | null
          file_name: string
          id?: string
          is_published?: boolean | null
          source_type?: string | null
          source_url?: string | null
          tags?: string[] | null
          updated_at?: string
          video_thumbnail?: string | null
          video_url?: string | null
          widget_id?: string | null
        }
        Update: {
          category?: string | null
          content?: string
          content_type?: string | null
          created_at?: string
          description?: string | null
          drive_file_id?: string | null
          embedding?: string | null
          file_name?: string
          id?: string
          is_published?: boolean | null
          source_type?: string | null
          source_url?: string | null
          tags?: string[] | null
          updated_at?: string
          video_thumbnail?: string | null
          video_url?: string | null
          widget_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_documents_widget_id_fkey"
            columns: ["widget_id"]
            isOneToOne: false
            referencedRelation: "widget_configurations"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_logs: {
        Row: {
          body: string | null
          created_at: string
          error_message: string | null
          id: string
          metadata: Json | null
          notification_type: string
          provider: string | null
          provider_response: Json | null
          recipient_email: string | null
          recipient_id: string | null
          recipient_phone: string | null
          subject: string | null
          success: boolean
          widget_id: string | null
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          metadata?: Json | null
          notification_type: string
          provider?: string | null
          provider_response?: Json | null
          recipient_email?: string | null
          recipient_id?: string | null
          recipient_phone?: string | null
          subject?: string | null
          success?: boolean
          widget_id?: string | null
        }
        Update: {
          body?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          metadata?: Json | null
          notification_type?: string
          provider?: string | null
          provider_response?: Json | null
          recipient_email?: string | null
          recipient_id?: string | null
          recipient_phone?: string | null
          subject?: string | null
          success?: boolean
          widget_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notification_logs_widget_id_fkey"
            columns: ["widget_id"]
            isOneToOne: false
            referencedRelation: "widget_configurations"
            referencedColumns: ["id"]
          },
        ]
      }
      passkey_challenges: {
        Row: {
          challenge: string
          created_at: string
          expires_at: string
          id: string
          type: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          challenge: string
          created_at?: string
          expires_at?: string
          id?: string
          type: string
          user_id?: string | null
        }
        Update: {
          challenge?: string
          created_at?: string
          expires_at?: string
          id?: string
          type?: string
          user_id?: string | null
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          updated_at?: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      session_assignment_history: {
        Row: {
          action: string
          assigned_by_id: string | null
          assigned_by_name: string | null
          conversation_id: string
          created_at: string
          from_agent_id: string | null
          from_agent_name: string | null
          id: string
          notes: string | null
          session_id: string
          to_agent_id: string | null
          to_agent_name: string | null
          widget_id: string
        }
        ComputedFields: never
        Insert: {
          action?: string
          assigned_by_id?: string | null
          assigned_by_name?: string | null
          conversation_id: string
          created_at?: string
          from_agent_id?: string | null
          from_agent_name?: string | null
          id?: string
          notes?: string | null
          session_id: string
          to_agent_id?: string | null
          to_agent_name?: string | null
          widget_id: string
        }
        Update: {
          action?: string
          assigned_by_id?: string | null
          assigned_by_name?: string | null
          conversation_id?: string
          created_at?: string
          from_agent_id?: string | null
          from_agent_name?: string | null
          id?: string
          notes?: string | null
          session_id?: string
          to_agent_id?: string | null
          to_agent_name?: string | null
          widget_id?: string
        }
        Relationships: []
      }
      simulated_emails: {
        Row: {
          body: string | null
          created_at: string
          email_type: string | null
          id: string
          metadata: Json | null
          recipient_email: string
          subject: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          email_type?: string | null
          id?: string
          metadata?: Json | null
          recipient_email: string
          subject: string
        }
        Update: {
          body?: string | null
          created_at?: string
          email_type?: string | null
          id?: string
          metadata?: Json | null
          recipient_email?: string
          subject?: string
        }
        Relationships: []
      }
      subscriptions: {
        Row: {
          created_at: string
          current_period_end: string | null
          id: string
          plan_type: string
          status: string
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          trial_ends_at: string | null
          updated_at: string
          user_id: string
          widget_limit: number
          is_trial_active: boolean | null
        }
        ComputedFields: "is_trial_active"
        Insert: {
          created_at?: string
          current_period_end?: string | null
          id?: string
          plan_type?: string
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          trial_ends_at?: string | null
          updated_at?: string
          user_id: string
          widget_limit?: number
        }
        Update: {
          created_at?: string
          current_period_end?: string | null
          id?: string
          plan_type?: string
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          trial_ends_at?: string | null
          updated_at?: string
          user_id?: string
          widget_limit?: number
        }
        Relationships: []
      }
      support_agents: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string
          id: string
          name: string
          password_change_required: boolean | null
          user_id: string
          widget_id: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email: string
          id?: string
          name: string
          password_change_required?: boolean | null
          user_id: string
          widget_id: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string
          id?: string
          name?: string
          password_change_required?: boolean | null
          user_id?: string
          widget_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_agents_widget_id_fkey"
            columns: ["widget_id"]
            isOneToOne: false
            referencedRelation: "widget_configurations"
            referencedColumns: ["id"]
          },
        ]
      }
      support_sessions: {
        Row: {
          admin_user_id: string | null
          agent_notes: string | null
          conversation_id: string
          created_at: string
          customer_rating: number | null
          id: string
          inactivity_offer_sent_at: string | null
          joined_at: string | null
          last_agent_message_at: string | null
          last_notified_at: string | null
          last_reminder_at: string | null
          last_requested_at: string | null
          notes_updated_at: string | null
          notes_updated_by: string | null
          rated_at: string | null
          rating_feedback: string | null
          resolved_at: string | null
          status: string
          unread_count: number | null
          updated_at: string
          user_email: string | null
          widget_id: string
        }
        ComputedFields: never
        Insert: {
          admin_user_id?: string | null
          agent_notes?: string | null
          conversation_id: string
          created_at?: string
          customer_rating?: number | null
          id?: string
          inactivity_offer_sent_at?: string | null
          joined_at?: string | null
          last_agent_message_at?: string | null
          last_notified_at?: string | null
          last_reminder_at?: string | null
          last_requested_at?: string | null
          notes_updated_at?: string | null
          notes_updated_by?: string | null
          rated_at?: string | null
          rating_feedback?: string | null
          resolved_at?: string | null
          status?: string
          unread_count?: number | null
          updated_at?: string
          user_email?: string | null
          widget_id: string
        }
        Update: {
          admin_user_id?: string | null
          agent_notes?: string | null
          conversation_id?: string
          created_at?: string
          customer_rating?: number | null
          id?: string
          inactivity_offer_sent_at?: string | null
          joined_at?: string | null
          last_agent_message_at?: string | null
          last_notified_at?: string | null
          last_reminder_at?: string | null
          last_requested_at?: string | null
          notes_updated_at?: string | null
          notes_updated_by?: string | null
          rated_at?: string | null
          rating_feedback?: string | null
          resolved_at?: string | null
          status?: string
          unread_count?: number | null
          updated_at?: string
          user_email?: string | null
          widget_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_sessions_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "chat_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_sessions_widget_id_fkey"
            columns: ["widget_id"]
            isOneToOne: false
            referencedRelation: "widget_configurations"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          assigned_agent_id: string | null
          assigned_agent_name: string | null
          assigned_at: string | null
          conversation_id: string | null
          created_at: string
          created_by_agent_id: string | null
          created_by_user_id: string | null
          description: string
          id: string
          notes: string | null
          priority: Database["public"]["Enums"]["ticket_priority"]
          resolved_at: string | null
          status: Database["public"]["Enums"]["ticket_status"]
          subject: string
          ticket_number: string
          updated_at: string
          visitor_email: string | null
          visitor_session_id: string | null
          widget_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_agent_id?: string | null
          assigned_agent_name?: string | null
          assigned_at?: string | null
          conversation_id?: string | null
          created_at?: string
          created_by_agent_id?: string | null
          created_by_user_id?: string | null
          description: string
          id?: string
          notes?: string | null
          priority?: Database["public"]["Enums"]["ticket_priority"]
          resolved_at?: string | null
          status?: Database["public"]["Enums"]["ticket_status"]
          subject: string
          ticket_number: string
          updated_at?: string
          visitor_email?: string | null
          visitor_session_id?: string | null
          widget_id: string
        }
        Update: {
          assigned_agent_id?: string | null
          assigned_agent_name?: string | null
          assigned_at?: string | null
          conversation_id?: string | null
          created_at?: string
          created_by_agent_id?: string | null
          created_by_user_id?: string | null
          description?: string
          id?: string
          notes?: string | null
          priority?: Database["public"]["Enums"]["ticket_priority"]
          resolved_at?: string | null
          status?: Database["public"]["Enums"]["ticket_status"]
          subject?: string
          ticket_number?: string
          updated_at?: string
          visitor_email?: string | null
          visitor_session_id?: string | null
          widget_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_tickets_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "chat_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_tickets_widget_id_fkey"
            columns: ["widget_id"]
            isOneToOne: false
            referencedRelation: "widget_configurations"
            referencedColumns: ["id"]
          },
        ]
      }
      ticket_access_otps: {
        Row: {
          created_at: string
          email: string
          expires_at: string
          id: string
          otp_code: string
          used_at: string | null
          verified: boolean
          widget_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          otp_code: string
          used_at?: string | null
          verified?: boolean
          widget_id: string
        }
        Update: {
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          otp_code?: string
          used_at?: string | null
          verified?: boolean
          widget_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ticket_access_otps_widget_id_fkey"
            columns: ["widget_id"]
            isOneToOne: false
            referencedRelation: "widget_configurations"
            referencedColumns: ["id"]
          },
        ]
      }
      ticket_messages: {
        Row: {
          attachment_name: string | null
          attachment_size: number | null
          attachment_type: string | null
          attachment_url: string | null
          content: string
          created_at: string
          id: string
          sender_email: string | null
          sender_name: string | null
          sender_type: string
          sender_user_id: string | null
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          attachment_name?: string | null
          attachment_size?: number | null
          attachment_type?: string | null
          attachment_url?: string | null
          content: string
          created_at?: string
          id?: string
          sender_email?: string | null
          sender_name?: string | null
          sender_type: string
          sender_user_id?: string | null
          ticket_id: string
        }
        Update: {
          attachment_name?: string | null
          attachment_size?: number | null
          attachment_type?: string | null
          attachment_url?: string | null
          content?: string
          created_at?: string
          id?: string
          sender_email?: string | null
          sender_name?: string | null
          sender_type?: string
          sender_user_id?: string | null
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ticket_messages_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      user_passkeys: {
        Row: {
          counter: number
          created_at: string
          credential_id: string
          device_name: string | null
          id: string
          last_used_at: string | null
          public_key: string
          transports: string[] | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          counter?: number
          created_at?: string
          credential_id: string
          device_name?: string | null
          id?: string
          last_used_at?: string | null
          public_key: string
          transports?: string[] | null
          user_id: string
        }
        Update: {
          counter?: number
          created_at?: string
          credential_id?: string
          device_name?: string | null
          id?: string
          last_used_at?: string | null
          public_key?: string
          transports?: string[] | null
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_widget_assignments: {
        Row: {
          assigned_at: string
          assigned_by: string | null
          id: string
          user_id: string
          widget_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string
          assigned_by?: string | null
          id?: string
          user_id: string
          widget_id: string
        }
        Update: {
          assigned_at?: string
          assigned_by?: string | null
          id?: string
          user_id?: string
          widget_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_widget_assignments_widget_id_fkey"
            columns: ["widget_id"]
            isOneToOne: false
            referencedRelation: "widget_configurations"
            referencedColumns: ["id"]
          },
        ]
      }
      widget_configurations: {
        Row: {
          admin_email: string | null
          agent_inactivity_hours: number | null
          ai_name: string | null
          ai_specialization: string | null
          appointment_calendar_link: string | null
          appointment_scheduling_enabled: boolean
          auto_open: boolean
          brand_disclosure: string
          brand_name: string | null
          consent_text: string | null
          crawl_exclude_paths: string[]
          created_at: string
          custom_ai_api_key_name: string | null
          custom_ai_model: string | null
          custom_ai_provider: string | null
          daily_recap_hour: number | null
          daily_recap_timezone: string | null
          default_language: string
          domain: string
          draft_config: Json | null
          draft_updated_at: string | null
          draft_updated_by: string | null
          ecommerce_feed_recurrency: string | null
          ecommerce_feed_sync_day: string | null
          ecommerce_feed_sync_time: string | null
          ecommerce_feed_url: string | null
          email_daily_recap: boolean | null
          email_from_address: string | null
          email_from_name: string | null
          email_human_support_requests: boolean | null
          email_notifications_enabled: boolean | null
          email_reply_to: string | null
          enabled: boolean
          gemini_cache_expires_at: string | null
          gemini_cache_id: string | null
          google_drive_connected: boolean | null
          google_drive_folder_id: string | null
          google_drive_last_synced_at: string | null
          greeting: string | null
          human_handoff_enabled: boolean
          id: string
          knowledge_last_synced_at: string | null
          knowledge_source_website: string | null
          knowledge_sync_status: string | null
          launcher_emoji: string | null
          lead_recipient_email: string | null
          multi_chat_enabled: boolean
          open_delay: number
          openai_assistant_id: string | null
          openai_vector_store_id: string | null
          owner_user_id: string | null
          position: string
          position_desktop: string
          position_mobile: string
          primary_color: string
          privacy_url: string | null
          quick_help_tiles: Json | null
          rag_optimization_enabled: boolean | null
          reminder_cooldown_minutes: number
          schedule_label: string | null
          staging_domains: string[]
          support_hours: string | null
          support_inactivity_timeout: number
          support_online: boolean
          support_schedule: Json | null
          support_timezone: string | null
          terms_url: string | null
          tickets_enabled: boolean
          timezone: string | null
          training_data_content: string | null
          training_data_file_name: string | null
          updated_at: string
          use_custom_ai: boolean | null
          website_last_synced_at: string | null
          welcome_message: string | null
          white_label: boolean
          widget_font: string | null
          widget_title: string | null
          widget_variant: string
          widget_version: string | null
        }
        ComputedFields: never
        Insert: {
          admin_email?: string | null
          agent_inactivity_hours?: number | null
          ai_name?: string | null
          ai_specialization?: string | null
          appointment_calendar_link?: string | null
          appointment_scheduling_enabled?: boolean
          auto_open?: boolean
          brand_disclosure?: string
          brand_name?: string | null
          consent_text?: string | null
          crawl_exclude_paths?: string[]
          created_at?: string
          custom_ai_api_key_name?: string | null
          custom_ai_model?: string | null
          custom_ai_provider?: string | null
          daily_recap_hour?: number | null
          daily_recap_timezone?: string | null
          default_language?: string
          domain: string
          draft_config?: Json | null
          draft_updated_at?: string | null
          draft_updated_by?: string | null
          ecommerce_feed_recurrency?: string | null
          ecommerce_feed_sync_day?: string | null
          ecommerce_feed_sync_time?: string | null
          ecommerce_feed_url?: string | null
          email_daily_recap?: boolean | null
          email_from_address?: string | null
          email_from_name?: string | null
          email_human_support_requests?: boolean | null
          email_notifications_enabled?: boolean | null
          email_reply_to?: string | null
          enabled?: boolean
          gemini_cache_expires_at?: string | null
          gemini_cache_id?: string | null
          google_drive_connected?: boolean | null
          google_drive_folder_id?: string | null
          google_drive_last_synced_at?: string | null
          greeting?: string | null
          human_handoff_enabled?: boolean
          id?: string
          knowledge_last_synced_at?: string | null
          knowledge_source_website?: string | null
          knowledge_sync_status?: string | null
          launcher_emoji?: string | null
          lead_recipient_email?: string | null
          multi_chat_enabled?: boolean
          open_delay?: number
          openai_assistant_id?: string | null
          openai_vector_store_id?: string | null
          owner_user_id?: string | null
          position?: string
          position_desktop?: string
          position_mobile?: string
          primary_color?: string
          privacy_url?: string | null
          quick_help_tiles?: Json | null
          rag_optimization_enabled?: boolean | null
          reminder_cooldown_minutes?: number
          schedule_label?: string | null
          staging_domains?: string[]
          support_hours?: string | null
          support_inactivity_timeout?: number
          support_online?: boolean
          support_schedule?: Json | null
          support_timezone?: string | null
          terms_url?: string | null
          tickets_enabled?: boolean
          timezone?: string | null
          training_data_content?: string | null
          training_data_file_name?: string | null
          updated_at?: string
          use_custom_ai?: boolean | null
          website_last_synced_at?: string | null
          welcome_message?: string | null
          white_label?: boolean
          widget_font?: string | null
          widget_title?: string | null
          widget_variant?: string
          widget_version?: string | null
        }
        Update: {
          admin_email?: string | null
          agent_inactivity_hours?: number | null
          ai_name?: string | null
          ai_specialization?: string | null
          appointment_calendar_link?: string | null
          appointment_scheduling_enabled?: boolean
          auto_open?: boolean
          brand_disclosure?: string
          brand_name?: string | null
          consent_text?: string | null
          crawl_exclude_paths?: string[]
          created_at?: string
          custom_ai_api_key_name?: string | null
          custom_ai_model?: string | null
          custom_ai_provider?: string | null
          daily_recap_hour?: number | null
          daily_recap_timezone?: string | null
          default_language?: string
          domain?: string
          draft_config?: Json | null
          draft_updated_at?: string | null
          draft_updated_by?: string | null
          ecommerce_feed_recurrency?: string | null
          ecommerce_feed_sync_day?: string | null
          ecommerce_feed_sync_time?: string | null
          ecommerce_feed_url?: string | null
          email_daily_recap?: boolean | null
          email_from_address?: string | null
          email_from_name?: string | null
          email_human_support_requests?: boolean | null
          email_notifications_enabled?: boolean | null
          email_reply_to?: string | null
          enabled?: boolean
          gemini_cache_expires_at?: string | null
          gemini_cache_id?: string | null
          google_drive_connected?: boolean | null
          google_drive_folder_id?: string | null
          google_drive_last_synced_at?: string | null
          greeting?: string | null
          human_handoff_enabled?: boolean
          id?: string
          knowledge_last_synced_at?: string | null
          knowledge_source_website?: string | null
          knowledge_sync_status?: string | null
          launcher_emoji?: string | null
          lead_recipient_email?: string | null
          multi_chat_enabled?: boolean
          open_delay?: number
          openai_assistant_id?: string | null
          openai_vector_store_id?: string | null
          owner_user_id?: string | null
          position?: string
          position_desktop?: string
          position_mobile?: string
          primary_color?: string
          privacy_url?: string | null
          quick_help_tiles?: Json | null
          rag_optimization_enabled?: boolean | null
          reminder_cooldown_minutes?: number
          schedule_label?: string | null
          staging_domains?: string[]
          support_hours?: string | null
          support_inactivity_timeout?: number
          support_online?: boolean
          support_schedule?: Json | null
          support_timezone?: string | null
          terms_url?: string | null
          tickets_enabled?: boolean
          timezone?: string | null
          training_data_content?: string | null
          training_data_file_name?: string | null
          updated_at?: string
          use_custom_ai?: boolean | null
          website_last_synced_at?: string | null
          welcome_message?: string | null
          white_label?: boolean
          widget_font?: string | null
          widget_title?: string | null
          widget_variant?: string
          widget_version?: string | null
        }
        Relationships: []
      }
      widget_domain_aliases: {
        Row: {
          created_at: string
          domain: string
          id: string
          widget_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          domain: string
          id?: string
          widget_id: string
        }
        Update: {
          created_at?: string
          domain?: string
          id?: string
          widget_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "widget_domain_aliases_widget_id_fkey"
            columns: ["widget_id"]
            isOneToOne: false
            referencedRelation: "widget_configurations"
            referencedColumns: ["id"]
          },
        ]
      }
      widget_user_permissions: {
        Row: {
          can_edit_widget_settings: boolean
          can_join_live_chat: boolean
          can_manage_tickets: boolean
          can_view_analytics: boolean
          can_view_chat_logs: boolean
          can_view_tickets: boolean
          created_at: string
          id: string
          updated_at: string
          user_id: string
          widget_id: string
        }
        ComputedFields: never
        Insert: {
          can_edit_widget_settings?: boolean
          can_join_live_chat?: boolean
          can_manage_tickets?: boolean
          can_view_analytics?: boolean
          can_view_chat_logs?: boolean
          can_view_tickets?: boolean
          created_at?: string
          id?: string
          updated_at?: string
          user_id: string
          widget_id: string
        }
        Update: {
          can_edit_widget_settings?: boolean
          can_join_live_chat?: boolean
          can_manage_tickets?: boolean
          can_view_analytics?: boolean
          can_view_chat_logs?: boolean
          can_view_tickets?: boolean
          created_at?: string
          id?: string
          updated_at?: string
          user_id?: string
          widget_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "widget_user_permissions_widget_id_fkey"
            columns: ["widget_id"]
            isOneToOne: false
            referencedRelation: "widget_configurations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      notification_logs_widget_summary: {
        Row: {
          created_at: string | null
          error_message: string | null
          id: string | null
          notification_type: string | null
          provider: string | null
          recipient_email_masked: string | null
          recipient_phone_masked: string | null
          subject: string | null
          success: boolean | null
          widget_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          error_message?: string | null
          id?: string | null
          notification_type?: string | null
          provider?: string | null
          recipient_email_masked?: never
          recipient_phone_masked?: never
          subject?: string | null
          success?: boolean | null
          widget_id?: string | null
        }
        Update: {
          created_at?: string | null
          error_message?: string | null
          id?: string | null
          notification_type?: string | null
          provider?: string | null
          recipient_email_masked?: never
          recipient_phone_masked?: never
          subject?: string | null
          success?: boolean | null
          widget_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notification_logs_widget_id_fkey"
            columns: ["widget_id"]
            isOneToOne: false
            referencedRelation: "widget_configurations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      admin_update_user_plan: {
        Args: {
          admin_user_id: string
          new_plan_type: string
          target_user_id: string
        }
        Returns: undefined
      }
      admin_update_widget_limit: {
        Args: {
          admin_user_id: string
          new_widget_limit: number
          target_user_id: string
        }
        Returns: undefined
      }
      cleanup_expired_otps: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      cleanup_expired_passkey_challenges: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      discard_widget_draft: { Args: { _widget_id: string }; Returns: undefined }
      generate_ticket_number: { Args: { p_widget_id: string }; Returns: string }
      get_agent_name: { Args: { agent_id: string }; Returns: string }
      get_agent_widget_ids: { Args: { _user_id: string }; Returns: string[] }
      get_plan_features: {
        Args: { user_uuid: string }
        Returns: {
          can_contact_human: boolean
          has_advanced_support: boolean
          plan_type: string
          widget_limit: number
        }[]
      }
      get_user_widget_ids: { Args: { _user_id: string }; Returns: string[] }
      get_widget_allowlisted_domains: {
        Args: { _widget_id: string }
        Returns: string[]
      }
      get_widget_product_urls: {
        Args: { p_widget_id: string }
        Returns: {
          product_url: string
        }[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_admin: { Args: { _user_id: string }; Returns: boolean }
      is_assigned_to_session: {
        Args: { _session_id: string; _user_id: string }
        Returns: boolean
      }
      is_support_agent_for_widget: {
        Args: { _user_id: string; _widget_id: string }
        Returns: boolean
      }
      is_trial_active: {
        Args: {
          subscription_row: Omit<
            Database["public"]["Tables"]["subscriptions"]["Row"],
            Database["public"]["Tables"]["subscriptions"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      is_widget_owner: {
        Args: { _user_id: string; _widget_id: string }
        Returns: boolean
      }
      match_csv_knowledge: {
        Args: {
          match_count?: number
          match_threshold?: number
          match_widget_id: string
          query_embedding: string
        }
        Returns: {
          content_text: string
          file_name: string
          id: string
          row_data: Json
          similarity: number
        }[]
      }
      match_document_chunks: {
        Args: {
          match_count?: number
          match_threshold?: number
          match_widget_id: string
          query_embedding: string
        }
        Returns: {
          chunk_index: number
          content: string
          content_summary: string
          document_id: string
          file_name: string
          id: string
          similarity: number
          source_type: string
          source_url: string
        }[]
      }
      match_knowledge_documents: {
        Args: {
          match_count?: number
          match_threshold?: number
          match_widget_id: string
          query_embedding: string
        }
        Returns: {
          content: string
          file_name: string
          id: string
          similarity: number
          source_type: string
          source_url: string
        }[]
      }
      publish_widget_draft: { Args: { _widget_id: string }; Returns: undefined }
      search_csv_knowledge_fts: {
        Args: { p_limit?: number; p_query: string; p_widget_id: string }
        Returns: {
          content_text: string
          file_name: string
          id: string
          row_data: Json
          similarity: number
        }[]
      }
      search_knowledge_documents_fts: {
        Args: { p_limit?: number; p_query: string; p_widget_id: string }
        Returns: {
          content: string
          file_name: string
          id: string
          similarity: number
          source_type: string
          source_url: string
        }[]
      }
      suggest_csv_token_correction: {
        Args: { p_token: string; p_widget_id: string }
        Returns: string
      }
      user_is_agent_for_widget: {
        Args: { _user_id: string; _widget_id: string }
        Returns: boolean
      }
      user_is_agent_for_widget_id: {
        Args: { _user_id: string; _widget_id: string }
        Returns: boolean
      }
      user_is_assigned_to_widget: {
        Args: { _user_id: string; _widget_id: string }
        Returns: boolean
      }
      user_owns_widget: {
        Args: { _user_id: string; _widget_id: string }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user"
      ticket_priority: "low" | "medium" | "high" | "urgent"
      ticket_status: "open" | "in_progress" | "resolved" | "closed"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "moderator", "user"],
      ticket_priority: ["low", "medium", "high", "urgent"],
      ticket_status: ["open", "in_progress", "resolved", "closed"],
    },
  },
} as const
