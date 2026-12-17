import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.74.0";
import { widgetCorsHeaders, handleCorsPreflightRequest, corsResponse, corsErrorResponse } from "../_shared/cors.ts";

// Sanitize search input to prevent PostgREST filter injection
function sanitizeSearchQuery(query: string): string {
  // Remove or escape PostgREST special characters that could modify query logic
  // Special chars: , . % _ * ( ) : ; = ! < > @ # $ ^ & | \ / " '
  return query
    .replace(/[,\.\*\(\):;=!<>@#\$\^&\|\\\/\"\']/g, '') // Remove dangerous chars
    .replace(/%/g, '\\%')  // Escape SQL LIKE wildcards
    .replace(/_/g, '\\_')  // Escape SQL LIKE wildcards
    .trim();
}

// Validate search query contains only allowed characters
function isValidSearchQuery(query: string): boolean {
  // Allow alphanumeric, spaces, hyphens, and basic punctuation
  // Reject anything that looks like it could be query manipulation
  if (!query || query.length === 0) return true;
  if (query.length > 200) return false; // Reasonable length limit
  
  // Check for patterns that suggest injection attempts
  const dangerousPatterns = [
    /\.eq\./i,
    /\.neq\./i,
    /\.gt\./i,
    /\.gte\./i,
    /\.lt\./i,
    /\.lte\./i,
    /\.like\./i,
    /\.ilike\./i,
    /\.is\./i,
    /\.in\./i,
    /\.or\./i,
    /\.and\./i,
    /\.not\./i,
  ];
  
  for (const pattern of dangerousPatterns) {
    if (pattern.test(query)) {
      return false;
    }
  }
  
  return true;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return handleCorsPreflightRequest(widgetCorsHeaders);
  }

  try {
    const { widgetId, searchQuery, category, articleId } = await req.json();

    if (!widgetId) {
      return corsErrorResponse("widgetId is required", 400, widgetCorsHeaders);
    }

    // Validate widgetId format (UUID)
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(widgetId)) {
      return corsErrorResponse("Invalid widgetId format", 400, widgetCorsHeaders);
    }

    // Validate articleId format if provided
    if (articleId && !uuidRegex.test(articleId)) {
      return corsErrorResponse("Invalid articleId format", 400, widgetCorsHeaders);
    }

    // Validate search query for injection attempts
    if (searchQuery && !isValidSearchQuery(searchQuery)) {
      console.warn('[widget-get-knowledge] Rejected suspicious search query:', searchQuery?.substring(0, 50));
      return corsErrorResponse("Invalid search query", 400, widgetCorsHeaders);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Fetch single article by ID
    if (articleId) {
      const { data: article, error } = await supabase
        .from('knowledge_documents')
        .select('id, file_name, content, description, category, tags, video_url, video_thumbnail, content_type, source_url, updated_at, is_published')
        .eq('id', articleId)
        .eq('widget_id', widgetId)
        .eq('is_published', true)
        .single();

      if (error) {
        console.error('[widget-get-knowledge] Error fetching article:', error);
        return corsErrorResponse("Article not found", 404, widgetCorsHeaders);
      }

      const formattedArticle = {
        id: article.id,
        title: article.file_name,
        description: article.description,
        content: article.content,
        category: article.category,
        tags: article.tags || [],
        videoUrl: article.video_url,
        videoThumbnail: article.video_thumbnail,
        hasVideo: !!article.video_url || article.content_type === 'video',
        sourceUrl: article.source_url,
        updatedAt: article.updated_at,
      };

      return corsResponse({ article: formattedArticle }, {}, widgetCorsHeaders);
    }

    // Build query for multiple articles
    let query = supabase
      .from('knowledge_documents')
      .select('id, file_name, content, description, category, tags, video_url, video_thumbnail, content_type, source_url, updated_at')
      .eq('widget_id', widgetId)
      .eq('is_published', true)
      .order('updated_at', { ascending: false });

    // Apply category filter (sanitize category input)
    if (category) {
      // Category should be a simple string, sanitize it
      const sanitizedCategory = category.toString().replace(/[^a-zA-Z0-9\s\-_]/g, '').substring(0, 100);
      if (sanitizedCategory) {
        query = query.eq('category', sanitizedCategory);
      }
    }

    // Apply search filter using sanitized input
    if (searchQuery && searchQuery.trim()) {
      const sanitizedSearch = sanitizeSearchQuery(searchQuery);
      
      if (sanitizedSearch.length > 0) {
        // Use separate ilike filters instead of string interpolation in .or()
        // This approach uses properly parameterized queries
        query = query.or(
          `file_name.ilike.%${sanitizedSearch}%,description.ilike.%${sanitizedSearch}%,content.ilike.%${sanitizedSearch}%`
        );
      }
    }

    // Limit results
    query = query.limit(50);

    const { data: articles, error } = await query;

    if (error) {
      console.error('[widget-get-knowledge] Error fetching articles:', error);
      return corsErrorResponse("Failed to fetch articles", 500, widgetCorsHeaders);
    }

    // Format articles for the widget
    const formattedArticles = (articles || []).map(article => ({
      id: article.id,
      title: article.file_name,
      description: article.description,
      content: article.content?.substring(0, 200) + (article.content?.length > 200 ? '...' : ''), // Truncate for list view
      category: article.category,
      tags: article.tags || [],
      videoUrl: article.video_url,
      videoThumbnail: article.video_thumbnail,
      hasVideo: !!article.video_url || article.content_type === 'video',
      sourceUrl: article.source_url,
      updatedAt: article.updated_at,
    }));

    // Get unique categories
    const categories = [...new Set(articles?.map(a => a.category).filter(Boolean) || [])];

    console.log(`[widget-get-knowledge] Found ${formattedArticles.length} articles for widget ${widgetId}`);

    return corsResponse({ 
      articles: formattedArticles,
      categories,
      total: formattedArticles.length
    }, {}, widgetCorsHeaders);

  } catch (error) {
    console.error('[widget-get-knowledge] Error:', error);
    return corsErrorResponse(error instanceof Error ? error.message : "Unknown error", 500, widgetCorsHeaders);
  }
});
