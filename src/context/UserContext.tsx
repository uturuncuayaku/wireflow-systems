"use client";

import React, { createContext, useContext, useEffect, useState } from "react";

export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  roleTitle?: string;
  _count?: {
    ownedDocuments: number;
    shares: number;
  };
}

interface UserContextType {
  currentUser: User | null;
  users: User[];
  isLoading: boolean;
  isAuthenticated: boolean;
  authRoles: string[];
  isDrawerOpen: boolean;
  setCurrentUser: (user: User) => void;
  switchUser: (userId: string) => void;
  openDrawer: () => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;
  refreshUsers: () => Promise<void>;
}

const UserContext = createContext<UserContextType | undefined>(undefined);

// Default fallback users if API is loading
const SEEDED_USERS_DEFAULT: User[] = [
  {
    id: "user-alice",
    name: "Alice Johnson",
    email: "alice@wireflow.local",
    avatarUrl: null,
    roleTitle: "Team Lead & Document Owner",
  },
  {
    id: "user-bob",
    name: "Bob Smith",
    email: "bob@wireflow.local",
    avatarUrl: null,
    roleTitle: "Full Stack Engineer",
  },
  {
    id: "user-charlie",
    name: "Charlie Davis",
    email: "charlie@wireflow.local",
    avatarUrl: null,
    roleTitle: "Product Designer / Reviewer",
  },
];

export function UserProvider({ children }: { children: React.ReactNode }) {
  const [users, setUsers] = useState<User[]>(SEEDED_USERS_DEFAULT);
  const [currentUser, setCurrentUser] = useState<User | null>(SEEDED_USERS_DEFAULT[0]);
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authRoles, setAuthRoles] = useState<string[]>([]);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const fetchUsers = async () => {
    try {
      const [usersRes, sessionRes] = await Promise.all([
        fetch("/api/users"),
        fetch("/api/auth/session", { credentials: "same-origin" }).catch(() => null),
      ]);

      const sessionData =
        sessionRes && sessionRes.ok
          ? ((await sessionRes.json()) as {
              authenticated?: boolean;
              user?: { sub: string; email: string; roles: string[] };
            })
          : null;

      let mappedUsers = SEEDED_USERS_DEFAULT;
      if (usersRes.ok) {
        const data = await usersRes.json();
        if (Array.isArray(data) && data.length > 0) {
          mappedUsers = data.map((u: any) => ({
            ...u,
            roleTitle:
              u.id === "user-alice"
                ? "Team Lead & Document Owner"
                : u.id === "user-bob"
                ? "Full Stack Engineer"
                : "Product Reviewer",
          }));
          setUsers(mappedUsers);
        }
      }

      if (sessionData?.authenticated && sessionData.user) {
        setIsAuthenticated(true);
        setAuthRoles(sessionData.user.roles ?? []);
        setIsDrawerOpen(false);
        const byEmail = mappedUsers.find(
          (u) => u.email.toLowerCase() === sessionData.user!.email.toLowerCase()
        );
        setCurrentUser(
          byEmail ?? {
            id: sessionData.user.sub,
            name: sessionData.user.email.split("@")[0],
            email: sessionData.user.email,
            avatarUrl: null,
            roleTitle: "Keycloak SSO User",
          }
        );
        return;
      }

      setIsAuthenticated(false);
      setAuthRoles([]);
      const savedUserId =
        typeof window !== "undefined" ? localStorage.getItem("editor_active_user") : null;
      const matched = mappedUsers.find((u) => u.id === savedUserId);
      setCurrentUser(matched ?? mappedUsers[0]);
    } catch (err) {
      console.error("Failed to load users:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const switchUser = (userId: string) => {
    if (isAuthenticated) return;
    const selected = users.find((u) => u.id === userId);
    if (selected) {
      setCurrentUser(selected);
      if (typeof window !== "undefined") {
        localStorage.setItem("editor_active_user", selected.id);
        document.cookie = `editor_user_id=${selected.id}; path=/; max-age=86400`;
      }
    }
  };

  const openDrawer = () => {
    if (!isAuthenticated) setIsDrawerOpen(true);
  };
  const closeDrawer = () => setIsDrawerOpen(false);
  const toggleDrawer = () => {
    if (!isAuthenticated) setIsDrawerOpen((prev) => !prev);
  };

  return (
    <UserContext.Provider
      value={{
        currentUser,
        users,
        isLoading,
        isAuthenticated,
        authRoles,
        isDrawerOpen,
        setCurrentUser,
        switchUser,
        openDrawer,
        closeDrawer,
        toggleDrawer,
        refreshUsers: fetchUsers,
      }}
    >
      {children}
    </UserContext.Provider>
  );
}

export function useUser() {
  const context = useContext(UserContext);
  if (!context) {
    throw new Error("useUser must be used within a UserProvider");
  }
  return context;
}
