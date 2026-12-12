import type { Me } from "../types";

// Older servers omit the flags. The API independently enforces access.
export function canUseServices(
  user: Pick<Me, "role" | "serviceCenterAllowed"> | null,
) {
  return (
    user != null && user.role !== "guest" && user.serviceCenterAllowed !== false
  );
}
