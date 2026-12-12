export interface KeycloakClaims {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  realm_access?: {
    roles?: unknown;
  };
  resource_access?: Record<
    string,
    {
      roles?: unknown;
    }
  >;
}

export interface NormalizedRoles {
  realmRoles: string[];
  clientRoles: string[];
  allRoles: string[];
}

function extractStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return Array.from(
    new Set(
      value.filter(
        (item): item is string =>
          typeof item === "string" && item.trim().length > 0
      )
    )
  );
}

export function normalizeKeycloakRoles(
  claims: KeycloakClaims,
  clientId: string
): NormalizedRoles {
  const realmRoles = extractStringArray(claims.realm_access?.roles);
  const clientBlock = claims.resource_access?.[clientId];
  const clientRoles = extractStringArray(clientBlock?.roles);
  const allRoles = Array.from(new Set([...realmRoles, ...clientRoles]));

  return { realmRoles, clientRoles, allRoles };
}
