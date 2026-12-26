import type { RequestHandler } from "express";
import { AppError } from "../../lib/errors.js";
import type { EvalTokenRequest, UpdateProfileInput } from "./auth.schema.js";
import { formatUserProfile, type AuthService } from "./auth.service.js";

export class AuthController {
  constructor(private readonly service: AuthService) {}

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
}
