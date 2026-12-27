import type { RequestHandler } from "express";
import { AppError } from "../../lib/errors.js";
import type {
  CreateAddressInput,
  EvalTokenRequest,
  LoginCustomerInput,
  RegisterCustomerInput,
  UpdateAddressInput,
  UpdateProfileInput,
} from "./auth.schema.js";
import { formatUserProfile, type AuthService } from "./auth.service.js";

export class AuthController {
  constructor(private readonly service: AuthService) {}

  register: RequestHandler = async (_req, res) => {
    const input = res.locals.validatedBody as RegisterCustomerInput;
    const result = await this.service.registerCustomer(input);
    res.status(201).json({ data: result });
  };

  login: RequestHandler = async (_req, res) => {
    const input = res.locals.validatedBody as LoginCustomerInput;
    const result = await this.service.loginCustomer(input);
    res.status(200).json({ data: result });
  };

  /**
   * Mandatory evaluation endpoint: POST /api/eval/token
   * Returns { token } directly at top-level as required by the spec.
   */
  issueEvalToken: RequestHandler = async (_req, res) => {
    const input = res.locals.validatedBody as EvalTokenRequest;
    const { token } = await this.service.createEvalToken(input);
    res.status(201).json({ token });
  };

  issueDemoToken: RequestHandler = async (_req, res) => {
    const result = await this.service.createDemoToken();
    res.status(200).json({ data: result });
  };

  getMe: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    res.json({ data: formatUserProfile(req.user) });
  };

  updateMe: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const input = res.locals.validatedBody as UpdateProfileInput;
    const updated = await this.service.updateProfile(req.user.id, input);
    res.json({ data: updated });
  };

  listAddresses: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const list = await this.service.listAddresses(req.user.id);
    res.json({ data: list });
  };

  createAddress: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const input = res.locals.validatedBody as CreateAddressInput;
    const created = await this.service.createAddress(req.user.id, input);
    res.status(201).json({ data: created });
  };

  updateAddress: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { id } = res.locals.validatedParams as { id: string };
    const input = res.locals.validatedBody as UpdateAddressInput;
    const updated = await this.service.updateAddress(req.user.id, id, input);
    res.json({ data: updated });
  };

  setDefaultAddress: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { id } = res.locals.validatedParams as { id: string };
    const updated = await this.service.setDefaultAddress(req.user.id, id);
    res.json({ data: updated });
  };

  deleteAddress: RequestHandler = async (req, res) => {
    if (!req.user) throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    const { id } = res.locals.validatedParams as { id: string };
    const result = await this.service.deleteAddress(req.user.id, id);
    res.json({ data: result });
  };
}
