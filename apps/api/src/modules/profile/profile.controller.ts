import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Patch,
  StandardSchemaValidationPipe,
  UseGuards,
} from "@nestjs/common";
import {
  UpdateProfileSchema,
  type UpdateProfile,
} from "@tabula/contracts/http/profile";

import { AuthJsonGuard, AuthOriginGuard } from "../auth/auth-request.guard.js";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { SessionUser } from "../auth/session-request.js";
import { SessionGuard } from "../auth/session.guard.js";
import { ProfileService } from "./profile.service.js";

@Controller("users/profile")
@UseGuards(SessionGuard)
export class ProfileController {
  constructor(
    @Inject(ProfileService) private readonly profiles: ProfileService,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  get(@CurrentUser() user: SessionUser) {
    return this.profiles.get(user.id);
  }

  @Patch()
  @UseGuards(AuthOriginGuard, AuthJsonGuard)
  @Header("Cache-Control", "no-store")
  update(
    @CurrentUser() user: SessionUser,
    @Body({
      schema: UpdateProfileSchema,
      pipes: [StandardSchemaValidationPipe],
    })
    body: UpdateProfile,
  ) {
    return this.profiles.update(user.id, body);
  }
}
