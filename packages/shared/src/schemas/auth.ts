import { z } from 'zod';
import { emailSchema, passwordSchema } from './common.js';

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password').max(128),
  rememberMe: z.boolean().default(false),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const acceptInvitationSchema = z.object({
  password: passwordSchema,
  consents: z.object({
    terms: z.literal(true, { error: 'You must accept the terms' }),
    privacy: z.literal(true, { error: 'You must accept the privacy notice' }),
  }),
});
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: passwordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password').max(128),
  newPassword: passwordSchema,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export interface AuthTokensResponse {
  accessToken: string;
  /** seconds */
  expiresIn: number;
}

export interface SessionSummary {
  id: string;
  deviceLabel: string | null;
  ip: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
  current: boolean;
}

export const ACCESS_REQUEST_ROLES = ['student', 'trainer'] as const;
export type AccessRequestRole = (typeof ACCESS_REQUEST_ROLES)[number];

export const createAccessRequestSchema = z.object({
  name: z.string().trim().min(2, 'Enter your full name').max(120),
  email: emailSchema,
  requestedRole: z.enum(ACCESS_REQUEST_ROLES),
  note: z.string().trim().max(500).optional(),
});
export type CreateAccessRequestInput = z.infer<typeof createAccessRequestSchema>;

export const approveAccessRequestSchema = z.object({
  roleKeys: z.array(z.string().min(2).max(64)).min(1).max(6).optional(),
});
export type ApproveAccessRequestInput = z.infer<typeof approveAccessRequestSchema>;

export const rejectAccessRequestSchema = z.object({
  reviewNote: z.string().trim().max(240).optional(),
});
export type RejectAccessRequestInput = z.infer<typeof rejectAccessRequestSchema>;

export interface AccessRequestSummary {
  id: string;
  name: string;
  email: string;
  requestedRole: string;
  note: string | null;
  status: 'pending' | 'approved' | 'rejected';
  reviewedAt: string | null;
  reviewNote: string | null;
  createdUserId: string | null;
  createdAt: string;
}
