import { randomUUID } from "node:crypto";
import type { PrismaClient, User } from "@prisma/client";
import type { AppEnv } from "../../config/env.js";
import { AppError } from "../../lib/errors.js";
import { signAuthToken } from "../../lib/token.js";
import type { EvalTokenRequest, UpdateProfileInput } from "./auth.schema.js";

export function formatUserProfile(user: User) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    city: user.city,
    diet: user.diet,
    allergens: user.allergens,
    budget: user.budget,
    address: user.address,
    lat: user.lat,
    lng: user.lng,
  };
}

export class AuthService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly env: AppEnv
  ) {}

  /**
   * Creates a fresh, isolated evaluation user and returns a signed HS256
   * Bearer token usable by both this API and the future MCP server.
   */
  async createEvalToken(input: EvalTokenRequest): Promise<{ token: string; user: ReturnType<typeof formatUserProfile> }> {
    const evalId = randomUUID();
    const { profile } = input;

    const user = await this.prisma.user.create({
      data: {
        email: `eval-${evalId}@twiggy-genie.local`,
        name: `Eval User ${evalId.slice(0, 8)}`,
        city: profile.city ?? null,
        diet: profile.diet,
        allergens: profile.allergens,
        budget: profile.budget ?? null,
        address: profile.address ?? null,
        lat: profile.lat ?? null,
        lng: profile.lng ?? null,
      },
    });

    const token = signAuthToken(user.id, "eval", this.env.tokenSecret, this.env.tokenTtlSeconds);
    return { token, user: formatUserProfile(user) };
  }

  /**
   * Issues a Bearer token strictly for the seeded demo account (dev convenience).
   */
  async createDemoToken(): Promise<{ token: string; user: ReturnType<typeof formatUserProfile> }> {
    const user = await this.prisma.user.findUnique({
      where: { email: "demo@twiggy-genie.local" },
    });
    if (!user) {
      throw new AppError(404, "NOT_FOUND", "Demo user not found. Run npm run db:seed first.");
    }
    const token = signAuthToken(user.id, "demo", this.env.tokenSecret, this.env.tokenTtlSeconds);
    return { token, user: formatUserProfile(user) };
  }

  async updateProfile(userId: string, input: UpdateProfileInput) {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.city !== undefined ? { city: input.city } : {}),
        ...(input.diet !== undefined ? { diet: input.diet } : {}),
        ...(input.allergens !== undefined ? { allergens: input.allergens } : {}),
        ...(input.budget !== undefined ? { budget: input.budget } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.lat !== undefined ? { lat: input.lat } : {}),
        ...(input.lng !== undefined ? { lng: input.lng } : {}),
      },
    });
    return formatUserProfile(user);
  }
}
