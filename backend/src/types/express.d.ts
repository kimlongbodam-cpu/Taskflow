import type {
  MembershipStatus,
  OrganizationRole,
  UserStatus,
} from "@prisma/client";

declare global {
  namespace Express {
    interface User {
      id: string;
      email: string;
      name: string;
      status: UserStatus;
    }

    type AuthUser = User;

    interface OrganizationContext {
      id: string;
      role: OrganizationRole;
      membershipStatus: MembershipStatus;
    }

    interface Request {
      requestId: string;
      organization?: OrganizationContext;
    }
  }
}

export {};
