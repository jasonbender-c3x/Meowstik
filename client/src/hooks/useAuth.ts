
import { useQuery } from "@tanstack/react-query";
import type { User } from "@shared/schema";
import { MAX_CACHE_TTL_MS } from "@shared/cache-ttl";
import { getQueryFn } from "@/lib/queryClient";

export function useAuth() {
  const {
    data: user,
    isLoading,
    error,
  } = useQuery<User | null>({
    queryKey: ["/api/auth/user"],
    queryFn: getQueryFn({ on401: "returnNull" }),
    retry: false,
    staleTime: MAX_CACHE_TTL_MS,
  });

  // Corrected authentication check:
  // Instead of just `!!user`, we now check for a truthy `user` object
  // AND the presence of a `user.id`. This prevents an empty object `{}`
  // from being considered a valid user.
  // Also ensures user is an object and not null/undefined
  const isAuthenticated = !!user && typeof user === 'object' && 'id' in user && !!user.id;

  return {
    user,
    isLoading,
    isAuthenticated,
    error,
  };
}



