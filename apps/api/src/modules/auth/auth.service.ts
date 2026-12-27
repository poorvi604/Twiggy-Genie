import { randomUUID } from "node:crypto";
import type { CustomerAddress, PrismaClient, User } from "@prisma/client";
import type { AppEnv } from "../../config/env.js";
import { AppError } from "../../lib/errors.js";
import { hashPassword, verifyPassword } from "../../lib/password.js";
import { signAuthToken } from "../../lib/token.js";
import {
  normalizePhoneNumber,
  type CreateAddressInput,
  type EvalTokenRequest,
  type LoginCustomerInput,
  type RegisterCustomerInput,
  type UpdateAddressInput,
  type UpdateProfileInput,
} from "./auth.schema.js";

export function formatCustomerAddress(addr: CustomerAddress) {
  return {
    id: addr.id,
    label: addr.label,
    addressLine: addr.addressLine,
    city: addr.city,
    lat: addr.lat,
    lng: addr.lng,
    isDefault: addr.isDefault,
  };
}

export function formatUserProfile(user: User) {
  return {
    id: user.id,
    email: user.email,
    phone: user.phone ?? null,
    name: user.name,
    city: user.city,
    diet: user.diet,
    allergens: user.allergens,
    allergiesUnknown: user.allergiesUnknown,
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
   * Registers a new customer account with scrypt password hashing, unique phone,
   * mandatory delivery address/city, and optional diet/allergy/budget preferences.
   */
  async registerCustomer(
    input: RegisterCustomerInput
  ): Promise<{ token: string; user: ReturnType<typeof formatUserProfile> }> {
    const existingByPhone = await this.prisma.user.findUnique({
      where: { phone: input.phone },
    });
    if (existingByPhone) {
      throw new AppError(409, "CONFLICT", "An account with this phone number already exists.");
    }

    const normalizedEmail = input.email ? input.email.toLowerCase() : null;
    if (normalizedEmail) {
      const existingByEmail = await this.prisma.user.findUnique({
        where: { email: normalizedEmail },
      });
      if (existingByEmail) {
        throw new AppError(409, "CONFLICT", "An account with this email already exists.");
      }
    }

    const passwordHash = await hashPassword(input.password);
    // Preserve distinction: skipped allergies => UNKNOWN (true), explicit selection => false
    const allergiesUnknown =
      input.allergiesSkipped !== undefined
        ? input.allergiesSkipped
        : input.allergens === undefined;

    const user = await this.prisma.user.create({
      data: {
        email: normalizedEmail ?? `customer-${randomUUID()}@twiggy-genie.local`,
        phone: input.phone,
        passwordHash,
        name: input.name,
        city: input.city,
        diet: input.diet ?? null,
        allergens: allergiesUnknown ? [] : (input.allergens ?? []),
        allergiesUnknown,
        budget: input.budget ?? null,
        address: input.address,
      },
    });

    await this.prisma.customerAddress.create({
      data: {
        userId: user.id,
        label: "Home",
        addressLine: input.address,
        city: input.city,
        isDefault: true,
      },
    });

    const token = signAuthToken(user.id, "user", this.env.tokenSecret, this.env.tokenTtlSeconds);
    return { token, user: formatUserProfile(user) };
  }

  /**
   * Authenticates an existing customer by phone number or email + password.
   */
  async loginCustomer(
    input: LoginCustomerInput
  ): Promise<{ token: string; user: ReturnType<typeof formatUserProfile> }> {
    const rawIdentifier = input.identifier.trim();
    const isEmail = rawIdentifier.includes("@");

    const user = isEmail
      ? await this.prisma.user.findUnique({
          where: { email: rawIdentifier.toLowerCase() },
        })
      : await this.prisma.user.findUnique({
          where: { phone: normalizePhoneNumber(rawIdentifier) },
        });

    if (!user || !user.passwordHash) {
      throw new AppError(401, "UNAUTHORIZED", "Invalid phone/email or password.");
    }

    const valid = await verifyPassword(input.password, user.passwordHash);
    if (!valid) {
      throw new AppError(401, "UNAUTHORIZED", "Invalid phone/email or password.");
    }

    const token = signAuthToken(user.id, "user", this.env.tokenSecret, this.env.tokenTtlSeconds);
    return { token, user: formatUserProfile(user) };
  }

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
        allergiesUnknown: false,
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
    if (input.phone !== undefined) {
      const existingPhone = await this.prisma.user.findUnique({ where: { phone: input.phone } });
      if (existingPhone && existingPhone.id !== userId) {
        throw new AppError(409, "CONFLICT", "An account with this phone number already exists.");
      }
    }

    const normalizedEmail = input.email !== undefined ? input.email.toLowerCase() : undefined;
    if (normalizedEmail !== undefined) {
      const existingEmail = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (existingEmail && existingEmail.id !== userId) {
        throw new AppError(409, "CONFLICT", "An account with this email already exists.");
      }
    }

    const allergiesUnknownUpdate =
      input.allergiesSkipped !== undefined
        ? { allergiesUnknown: input.allergiesSkipped }
        : input.allergens !== undefined
          ? { allergiesUnknown: false }
          : {};

    const allergensUpdate =
      input.allergiesSkipped === true
        ? { allergens: [] }
        : input.allergens !== undefined
          ? { allergens: input.allergens }
          : {};

    const user = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(normalizedEmail !== undefined ? { email: normalizedEmail } : {}),
        ...(input.city !== undefined ? { city: input.city } : {}),
        ...(input.diet !== undefined ? { diet: input.diet } : {}),
        ...allergensUpdate,
        ...allergiesUnknownUpdate,
        ...(input.budget !== undefined ? { budget: input.budget } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.lat !== undefined ? { lat: input.lat } : {}),
        ...(input.lng !== undefined ? { lng: input.lng } : {}),
      },
    });
    return formatUserProfile(user);
  }

  async listAddresses(userId: string) {
    const rows = await this.prisma.customerAddress.findMany({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    });
    return rows.map(formatCustomerAddress);
  }

  private async syncUserDefaultAddress(
    tx: Pick<PrismaClient, "user">,
    userId: string,
    addr: { addressLine: string; city: string; lat: number | null; lng: number | null } | null
  ) {
    await tx.user.update({
      where: { id: userId },
      data: addr
        ? {
            address: addr.addressLine,
            city: addr.city,
            lat: addr.lat,
            lng: addr.lng,
          }
        : {
            address: null,
          },
    });
  }

  async createAddress(userId: string, input: CreateAddressInput) {
    return this.prisma.$transaction(async (tx) => {
      const existingCount = await tx.customerAddress.count({ where: { userId } });
      const makeDefault = input.isDefault || existingCount === 0;

      if (makeDefault) {
        await tx.customerAddress.updateMany({
          where: { userId, isDefault: true },
          data: { isDefault: false },
        });
      }

      const created = await tx.customerAddress.create({
        data: {
          userId,
          label: input.label,
          addressLine: input.addressLine,
          city: input.city,
          lat: input.lat ?? null,
          lng: input.lng ?? null,
          isDefault: makeDefault,
        },
      });

      if (makeDefault) {
        await this.syncUserDefaultAddress(tx, userId, created);
      }

      return formatCustomerAddress(created);
    });
  }

  async updateAddress(userId: string, addressId: string, input: UpdateAddressInput) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.customerAddress.findFirst({
        where: { id: addressId, userId },
      });
      if (!existing) {
        throw new AppError(404, "NOT_FOUND", "Address not found.");
      }

      const makeDefault = input.isDefault === true;
      if (makeDefault) {
        await tx.customerAddress.updateMany({
          where: { userId, isDefault: true },
          data: { isDefault: false },
        });
      }

      const updated = await tx.customerAddress.update({
        where: { id: addressId },
        data: {
          ...(input.label !== undefined ? { label: input.label } : {}),
          ...(input.addressLine !== undefined ? { addressLine: input.addressLine } : {}),
          ...(input.city !== undefined ? { city: input.city } : {}),
          ...(input.lat !== undefined ? { lat: input.lat } : {}),
          ...(input.lng !== undefined ? { lng: input.lng } : {}),
          ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
        },
      });

      if (updated.isDefault) {
        await this.syncUserDefaultAddress(tx, userId, updated);
      }

      return formatCustomerAddress(updated);
    });
  }

  async setDefaultAddress(userId: string, addressId: string) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.customerAddress.findFirst({
        where: { id: addressId, userId },
      });
      if (!existing) {
        throw new AppError(404, "NOT_FOUND", "Address not found.");
      }

      await tx.customerAddress.updateMany({
        where: { userId, isDefault: true },
        data: { isDefault: false },
      });

      const updated = await tx.customerAddress.update({
        where: { id: addressId },
        data: { isDefault: true },
      });

      await this.syncUserDefaultAddress(tx, userId, updated);
      return formatCustomerAddress(updated);
    });
  }

  async deleteAddress(userId: string, addressId: string) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.customerAddress.findFirst({
        where: { id: addressId, userId },
      });
      if (!existing) {
        throw new AppError(404, "NOT_FOUND", "Address not found.");
      }

      await tx.customerAddress.delete({ where: { id: addressId } });

      if (existing.isDefault) {
        const nextAddr = await tx.customerAddress.findFirst({
          where: { userId },
          orderBy: { createdAt: "asc" },
        });
        if (nextAddr) {
          const promoted = await tx.customerAddress.update({
            where: { id: nextAddr.id },
            data: { isDefault: true },
          });
          await this.syncUserDefaultAddress(tx, userId, promoted);
        } else {
          await this.syncUserDefaultAddress(tx, userId, null);
        }
      }

      return { deleted: true, id: addressId };
    });
  }
}
