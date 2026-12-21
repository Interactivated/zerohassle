import { corsErrorResponse, adminCorsHeaders } from "./cors.ts";
import { table, type DbClient } from "./types.ts";

// Minimal Supabase client + user contracts to avoid heavy imports in edge runtime
export interface AuthenticatedUser {
  id: string;
  email?: string;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

/** The fields every supabase-js version returns for a signed-in user. */
type AuthUserLike = {
  id: string;
  email?: string;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
};

export type SupabaseAuthClient = {
  auth: {
    getUser(token: string): PromiseLike<{
      data: { user: AuthUserLike | null };
      error: { message?: string } | null;
    }>;
  };
};

type CorsHeaders = {
  "Access-Control-Allow-Origin": string;
  "Access-Control-Allow-Methods": string;
  "Access-Control-Allow-Headers": string;
  "Access-Control-Max-Age": string;
};

export type SupabaseDatabaseClient = SupabaseAuthClient & Pick<DbClient, "from">;

export interface RequireAuthOptions {
  supabaseClient: SupabaseAuthClient;
  corsHeaders?: CorsHeaders;
  roleCheck?: (user: AuthenticatedUser) => Promise<boolean>;
  roleErrorMessage?: string;
  logger?: (message: string, context?: Record<string, unknown>) => void;
}

interface AuthSuccess {
  user: AuthenticatedUser;
  token: string;
}

interface AuthFailure {
  response: Response;
}

export type RequireAuthResult = AuthSuccess | AuthFailure;

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.get("authorization") || req.headers.get("Authorization");
  if (!header) return null;

  const match = header.match(/^Bearer\s+(.+)$/i);
  if (match) {
    return match[1]?.trim() || null;
  }

  // Fallback: treat entire header as token (covers misconfigured clients)
  return header.trim() || null;
}

async function validateAuthToken(
  token: string,
  options: RequireAuthOptions,
): Promise<RequireAuthResult> {
  const {
    supabaseClient,
    corsHeaders = adminCorsHeaders,
    roleCheck,
    roleErrorMessage = "Forbidden",
    logger,
  } = options;

  const { data, error } = await supabaseClient.auth.getUser(token);
  const user = data?.user;

  if (error || !user) {
    logger?.("Invalid or expired JWT", { error: error?.message });
    return {
      response: corsErrorResponse("Unauthorized - invalid token", 401, corsHeaders),
    };
  }

  if (roleCheck) {
    try {
      const hasRole = await roleCheck(user);
      if (!hasRole) {
        logger?.("Authorization check failed", { userId: user.id });
        return {
          response: corsErrorResponse(roleErrorMessage, 403, corsHeaders),
        };
      }
    } catch (roleError) {
      logger?.("Role check threw", { error: roleError instanceof Error ? roleError.message : String(roleError) });
      return {
        response: corsErrorResponse("Authorization check failed", 500, corsHeaders),
      };
    }
  }

  return { user, token };
}

export async function requireAuth(
  req: Request,
  options: RequireAuthOptions
): Promise<RequireAuthResult> {
  const token = extractBearerToken(req);
  if (!token) {
    options.logger?.("Missing authorization header", { path: req.url });
    return {
      response: corsErrorResponse(
        "Unauthorized - missing authorization header",
        401,
        options.corsHeaders ?? adminCorsHeaders,
      ),
    };
  }

  return validateAuthToken(token, options);
}

export type OptionalAuthResult = RequireAuthResult | null;

export async function authenticateIfPresent(
  req: Request,
  options: RequireAuthOptions
): Promise<OptionalAuthResult> {
  const token = extractBearerToken(req);
  if (!token) {
    return null;
  }

  return validateAuthToken(token, options);
}

async function isAdminUser(
  supabaseClient: SupabaseDatabaseClient,
  userId: string
): Promise<boolean> {
  const { data, error } = await table(supabaseClient, "user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();

  if (error) {
    throw error;
  }

  return !!data;
}

interface RequireAdminAuthOptions extends RequireAuthOptions {
  supabaseClient: SupabaseDatabaseClient;
}

export async function requireAdminAuth(
  req: Request,
  options: RequireAdminAuthOptions
): Promise<RequireAuthResult> {
  const { supabaseClient } = options;
  return requireAuth(req, {
    ...options,
    roleErrorMessage: options.roleErrorMessage ?? "Admin access required",
    roleCheck: async (user) => isAdminUser(supabaseClient, user.id),
  });
}
