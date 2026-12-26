import { Router, type RequestHandler } from "express";
import { validateBody } from "../../middleware/validate.js";
import { EvalTokenRequestSchema, UpdateProfileSchema } from "./auth.schema.js";
import type { AuthController } from "./auth.controller.js";

export function createAuthRouters(controller: AuthController, requireAuth: RequestHandler) {
  const evalRouter = Router();
  evalRouter.post("/token", validateBody(EvalTokenRequestSchema), controller.issueEvalToken);

  const authRouter = Router();
  authRouter.post("/demo-token", controller.issueDemoToken);

  const meRouter = Router();
  meRouter.get("/", requireAuth, controller.getMe);
  meRouter.patch("/", requireAuth, validateBody(UpdateProfileSchema), controller.updateMe);

  return { evalRouter, authRouter, meRouter };
}
