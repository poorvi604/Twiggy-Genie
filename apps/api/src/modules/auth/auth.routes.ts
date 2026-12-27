import { Router, type RequestHandler } from "express";
import { validateBody, validateParams } from "../../middleware/validate.js";
import {
  AddressIdParamsSchema,
  CreateAddressSchema,
  EvalTokenRequestSchema,
  LoginCustomerSchema,
  RegisterCustomerSchema,
  UpdateAddressSchema,
  UpdateProfileSchema,
} from "./auth.schema.js";
import type { AuthController } from "./auth.controller.js";

export function createAuthRouters(controller: AuthController, requireAuth: RequestHandler) {
  const evalRouter = Router();
  evalRouter.post("/token", validateBody(EvalTokenRequestSchema), controller.issueEvalToken);

  const authRouter = Router();
  authRouter.post("/register", validateBody(RegisterCustomerSchema), controller.register);
  authRouter.post("/login", validateBody(LoginCustomerSchema), controller.login);
  authRouter.post("/demo-token", controller.issueDemoToken);

  const meRouter = Router();
  meRouter.get("/", requireAuth, controller.getMe);
  meRouter.patch("/", requireAuth, validateBody(UpdateProfileSchema), controller.updateMe);
  meRouter.get("/addresses", requireAuth, controller.listAddresses);
  meRouter.post("/addresses", requireAuth, validateBody(CreateAddressSchema), controller.createAddress);
  meRouter.patch(
    "/addresses/:id",
    requireAuth,
    validateParams(AddressIdParamsSchema),
    validateBody(UpdateAddressSchema),
    controller.updateAddress
  );
  meRouter.post(
    "/addresses/:id/default",
    requireAuth,
    validateParams(AddressIdParamsSchema),
    controller.setDefaultAddress
  );
  meRouter.delete(
    "/addresses/:id",
    requireAuth,
    validateParams(AddressIdParamsSchema),
    controller.deleteAddress
  );

  return { evalRouter, authRouter, meRouter };
}
