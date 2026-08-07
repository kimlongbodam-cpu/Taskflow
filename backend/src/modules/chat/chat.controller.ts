import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { CurrentOrganization } from "@/common/decorators/current-organization.decorator";
import { CurrentUser } from "@/common/decorators/current-user.decorator";
import { OrganizationContextGuard } from "@/common/guards/organization-context.guard";
import { RolesGuard } from "@/common/guards/roles.guard";
import { JwtAuthGuard } from "@/platform/auth/jwt-auth.guard";
import { ChatService } from "./chat.service";
import { CreateChannelDto } from "./dto/create-channel.dto";
import { CreateDirectDto } from "./dto/create-direct.dto";
import { CreateMessageDto } from "./dto/create-message.dto";
import { ListMessagesQuery } from "./dto/list-messages.query";

@Controller()
@UseGuards(JwtAuthGuard, OrganizationContextGuard, RolesGuard)
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Get("channels")
  listChannels(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
  ) {
    return this.chatService.listChannels(organization.id, user.id);
  }

  @Post("channels")
  createChannel(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Body() dto: CreateChannelDto,
  ) {
    return this.chatService.createChannel(organization.id, user.id, dto);
  }

  /** Open or reuse a 1-1 DIRECT chat with another member. */
  @Post("channels/direct")
  createDirect(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Body() dto: CreateDirectDto,
  ) {
    return this.chatService.createDirect(organization.id, user.id, dto);
  }

  @Get("channels/:channelId")
  getChannel(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("channelId", new ParseUUIDPipe()) channelId: string,
  ) {
    return this.chatService.getChannel(organization.id, user.id, channelId);
  }

  @Get("channels/:channelId/messages")
  listMessages(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("channelId", new ParseUUIDPipe()) channelId: string,
    @Query() query: ListMessagesQuery,
  ) {
    return this.chatService.listMessages(
      organization.id,
      user.id,
      channelId,
      query,
    );
  }

  @Post("channels/:channelId/messages")
  sendMessage(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("channelId", new ParseUUIDPipe()) channelId: string,
    @Body() dto: CreateMessageDto,
  ) {
    return this.chatService.sendMessage(
      organization.id,
      user.id,
      channelId,
      dto,
    );
  }

  @Post("channels/:channelId/read")
  markRead(
    @CurrentOrganization() organization: Express.OrganizationContext,
    @CurrentUser() user: Express.AuthUser,
    @Param("channelId", new ParseUUIDPipe()) channelId: string,
    @Body() body: { messageId: string },
  ) {
    return this.chatService.markRead(
      organization.id,
      user.id,
      channelId,
      body.messageId,
    );
  }
}
