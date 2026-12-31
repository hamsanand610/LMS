import { Injectable, Logger } from '@nestjs/common';
import {
  DEFAULT_TERMS,
  TAXONOMY_KEYS,
  brandingSeedsSchema,
  deriveTokens,
  moduleFlagKey,
} from '@lms/shared';
import {
  DEMO_ADMIN_EMAIL,
  DEMO_ADMIN_NAME,
  DEMO_ORG_KEY,
  DEMO_ORG_NAME,
  type AuthUser,
} from '../../core/auth/auth-user.js';
import { ForbiddenError } from '../../core/http/errors.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { AuthContextService } from '../../core/auth/auth-context.service.js';
import { MODULE_MANIFESTS } from '../manifests.js';
import { syncPermissionCatalogue, syncSystemRoles } from '../rbac/sync.js';
import { AuthService, type IssuedTokens } from './auth.service.js';

const DEMO_TRAINERS = [
  {
    name: 'Raghavendra Iyer (Demo)',
    email: 'trainer.java@demo.siacademy.invalid',
    subject: 'Core Java',
  },
  {
    name: 'Meenakshi Sundaram (Demo)',
    email: 'trainer.sql@demo.siacademy.invalid',
    subject: 'SQL & Databases',
  },
  {
    name: 'Karthik Subramanian (Demo)',
    email: 'trainer.web@demo.siacademy.invalid',
    subject: 'Web Development',
  },
] as const;

const DEMO_STUDENTS = [
  {
    name: 'Aarav Sharma (Demo)',
    email: 'student01@demo.siacademy.invalid',
    code: 'DEMO-STU-001',
    batchIndex: 0,
  },
  {
    name: 'Diya Nair (Demo)',
    email: 'student02@demo.siacademy.invalid',
    code: 'DEMO-STU-002',
    batchIndex: 0,
  },
  {
    name: 'Ishaan Verma (Demo)',
    email: 'student03@demo.siacademy.invalid',
    code: 'DEMO-STU-003',
    batchIndex: 0,
  },
  {
    name: 'Ananya Reddy (Demo)',
    email: 'student04@demo.siacademy.invalid',
    code: 'DEMO-STU-004',
    batchIndex: 0,
  },
  {
    name: 'Vihaan Kulkarni (Demo)',
    email: 'student05@demo.siacademy.invalid',
    code: 'DEMO-STU-005',
    batchIndex: 0,
  },
  {
    name: 'Saanvi Menon (Demo)',
    email: 'student06@demo.siacademy.invalid',
    code: 'DEMO-STU-006',
    batchIndex: 0,
  },
  {
    name: 'Arjun Patel (Demo)',
    email: 'student07@demo.siacademy.invalid',
    code: 'DEMO-STU-007',
    batchIndex: 1,
  },
  {
    name: 'Myra Joshi (Demo)',
    email: 'student08@demo.siacademy.invalid',
    code: 'DEMO-STU-008',
    batchIndex: 1,
  },
  {
    name: 'Kabir Rao (Demo)',
    email: 'student09@demo.siacademy.invalid',
    code: 'DEMO-STU-009',
    batchIndex: 1,
  },
  {
    name: 'Kiara Mishra (Demo)',
    email: 'student10@demo.siacademy.invalid',
    code: 'DEMO-STU-010',
    batchIndex: 1,
  },
  {
    name: 'Reyansh Pillai (Demo)',
    email: 'student11@demo.siacademy.invalid',
    code: 'DEMO-STU-011',
    batchIndex: 1,
  },
  {
    name: 'Aadhya Bose (Demo)',
    email: 'student12@demo.siacademy.invalid',
    code: 'DEMO-STU-012',
    batchIndex: 1,
  },
] as const;

function utcDate(offsetDays: number): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays));
}

/**
 * Manages the isolated demonstration tenant (`si-academy-demo`), its dedicated Demo Super Admin
 * identity, and synthetic demonstration data lifecycle (bootstrap + safe reset).
 */
@Injectable()
export class DemoService {
  private readonly logger = new Logger(DemoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly authContext: AuthContextService,
  ) {}

  async startDemoSession(deviceLabel: string | null): Promise<{
    user: { id: string; name: string; email: string };
    tokens: IssuedTokens;
  }> {
    const admin = await this.ensureDemoEnvironment();
    const tokens = await this.auth.issueDemoSession(admin.id, admin.tokenVersion, deviceLabel);
    return {
      user: { id: admin.id, name: admin.name, email: admin.email },
      tokens,
    };
  }

  async resetDemoData(user: AuthUser): Promise<{ reset: true }> {
    if (!user.isDemo) {
      throw new ForbiddenError('Only a demo session may reset demonstration data.');
    }
    const org = await this.prisma.organization.findUnique({ where: { key: DEMO_ORG_KEY } });
    if (!org || org.id !== user.organizationId) {
      throw new ForbiddenError('Demo organisation mismatch.');
    }
    this.logger.log({ orgId: org.id }, '[DEMO] Resetting synthetic demonstration data');

    // Delete only rows owned by `si-academy-demo`, never touching the primary organisation.
    await this.prisma.$transaction(async (tx) => {
      await tx.auditLog.deleteMany({ where: { organizationId: org.id } });
      await tx.announcement.deleteMany({ where: { organizationId: org.id } });
      await tx.doubt.deleteMany({ where: { organizationId: org.id } });
      await tx.feedbackForm.deleteMany({ where: { organizationId: org.id } });
      await tx.placementDrive.deleteMany({ where: { organizationId: org.id } });
      await tx.company.deleteMany({ where: { organizationId: org.id } });
      await tx.test.deleteMany({ where: { organizationId: org.id } });
      await tx.assignment.deleteMany({ where: { organizationId: org.id } });
      await tx.course.deleteMany({ where: { organizationId: org.id } });
      await tx.batchMember.deleteMany({ where: { batch: { organizationId: org.id } } });
      await tx.batchTrainer.deleteMany({ where: { batch: { organizationId: org.id } } });
      await tx.batch.deleteMany({ where: { organizationId: org.id } });
      await tx.program.deleteMany({ where: { organizationId: org.id } });
      await tx.studentProfile.deleteMany({
        where: { user: { organizationId: org.id, email: { not: DEMO_ADMIN_EMAIL } } },
      });
      await tx.trainerProfile.deleteMany({
        where: { user: { organizationId: org.id, email: { not: DEMO_ADMIN_EMAIL } } },
      });
      await tx.user.deleteMany({
        where: { organizationId: org.id, email: { not: DEMO_ADMIN_EMAIL } },
      });
    });

    await this.ensureDemoEnvironment(true);
    this.authContext.invalidateAll();
    return { reset: true };
  }

  async ensureDemoEnvironment(forceSeed = false): Promise<{
    id: string;
    name: string;
    email: string;
    tokenVersion: number;
  }> {
    const existingAdmin = await this.prisma.user.findFirst({
      where: {
        email: DEMO_ADMIN_EMAIL,
        deletedAt: null,
        organization: { key: DEMO_ORG_KEY },
      },
      select: { id: true, name: true, email: true, tokenVersion: true, organizationId: true },
    });

    if (existingAdmin && !forceSeed) {
      const hasBatches = await this.prisma.batch.count({
        where: { organizationId: existingAdmin.organizationId },
      });
      if (hasBatches > 0) return existingAdmin;
    }

    const org = await this.prisma.organization.upsert({
      where: { key: DEMO_ORG_KEY },
      create: {
        key: DEMO_ORG_KEY,
        name: DEMO_ORG_NAME,
        timezone: 'Asia/Kolkata',
        locale: 'en-IN',
      },
      update: { name: DEMO_ORG_NAME },
    });

    await syncPermissionCatalogue(this.prisma, MODULE_MANIFESTS);
    await syncSystemRoles(this.prisma, org.id);

    await this.seedOrgConfig(org.id);

    const superAdminRole = await this.prisma.role.findUniqueOrThrow({
      where: { organizationId_key: { organizationId: org.id, key: 'super_admin' } },
    });

    const admin = await this.prisma.user.upsert({
      where: { email: DEMO_ADMIN_EMAIL },
      create: {
        organizationId: org.id,
        email: DEMO_ADMIN_EMAIL,
        name: DEMO_ADMIN_NAME,
        status: 'active',
        passwordHash: null,
      },
      update: {
        organizationId: org.id,
        name: DEMO_ADMIN_NAME,
        status: 'active',
        deletedAt: null,
      },
    });

    await this.prisma.userRole.upsert({
      where: { userId_roleId: { userId: admin.id, roleId: superAdminRole.id } },
      create: { userId: admin.id, roleId: superAdminRole.id },
      update: {},
    });

    await this.seedSyntheticData(org.id, admin.id);

    return {
      id: admin.id,
      name: admin.name,
      email: admin.email,
      tokenVersion: admin.tokenVersion,
    };
  }

  private async seedOrgConfig(organizationId: string): Promise<void> {
    await this.prisma.setting.upsert({
      where: { organizationId_key: { organizationId, key: 'general' } },
      create: {
        organizationId,
        key: 'general',
        value: {
          instituteName: DEMO_ORG_NAME,
          supportEmail: 'demo-support@demo.siacademy.invalid',
          timezone: 'Asia/Kolkata',
          locale: 'en-IN',
        },
      },
      update: {},
    });

    const seeds = brandingSeedsSchema.parse({
      brandName: DEMO_ORG_NAME,
      primaryColor: '#7F2331',
    });
    const tokens = deriveTokens(seeds);
    await this.prisma.brandingSettings.upsert({
      where: { organizationId },
      create: { organizationId, seeds, computedTokens: tokens, version: 1 },
      update: {},
    });

    for (const manifest of MODULE_MANIFESTS) {
      const declared = [...manifest.flags];
      if (!manifest.core && !declared.some((f) => f.key === moduleFlagKey(manifest.key))) {
        declared.push({
          key: moduleFlagKey(manifest.key),
          description: `Enable the ${manifest.name} module`,
          default: true,
          kind: 'module',
        });
      }
      for (const flag of declared) {
        // Keep lab hints off in demo mode per ADR-0041; enable core showcase modules.
        const enabled = flag.key === 'ai.lab_hints' ? false : true;
        await this.prisma.featureFlag.upsert({
          where: { organizationId_key: { organizationId, key: flag.key } },
          create: {
            organizationId,
            key: flag.key,
            description: flag.description,
            enabled,
            kind: flag.kind,
            locked: flag.locked ?? false,
          },
          update: {},
        });
      }
    }

    for (const taxonomy of TAXONOMY_KEYS) {
      for (const [position, term] of DEFAULT_TERMS[taxonomy].entries()) {
        await this.prisma.taxonomyTerm.upsert({
          where: { organizationId_taxonomy_key: { organizationId, taxonomy, key: term.key } },
          create: {
            organizationId,
            taxonomy,
            key: term.key,
            label: term.label,
            position,
          },
          update: {},
        });
      }
    }
  }

  private async seedSyntheticData(organizationId: string, adminId: string): Promise<void> {
    const trainerRole = await this.prisma.role.findUniqueOrThrow({
      where: { organizationId_key: { organizationId, key: 'trainer' } },
    });
    const studentRole = await this.prisma.role.findUniqueOrThrow({
      where: { organizationId_key: { organizationId, key: 'student' } },
    });

    // Trainers
    const trainerProfiles: Array<{ id: string; subject: string }> = [];
    for (const t of DEMO_TRAINERS) {
      const user = await this.prisma.user.upsert({
        where: { email: t.email },
        create: {
          organizationId,
          email: t.email,
          name: t.name,
          status: 'active',
          passwordHash: null,
        },
        update: { organizationId, name: t.name, status: 'active', deletedAt: null },
      });
      await this.prisma.userRole.upsert({
        where: { userId_roleId: { userId: user.id, roleId: trainerRole.id } },
        create: { userId: user.id, roleId: trainerRole.id },
        update: {},
      });
      const profile = await this.prisma.trainerProfile.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
          subjects: [t.subject],
          headline: `${t.subject} Lead (Demo)`,
          bio: `Simulated trainer profile for ${t.subject}.`,
        },
        update: { subjects: [t.subject] },
      });
      trainerProfiles.push({ id: profile.id, subject: t.subject });
    }

    // Program & Batches
    const program = await this.prisma.program.upsert({
      where: { code: 'DEMO-JFS' },
      create: {
        organizationId,
        code: 'DEMO-JFS',
        name: 'Java Full-Stack & Cloud (Demo)',
        durationWeeks: 24,
        description: 'Simulated 24-week enterprise full-stack training programme.',
      },
      update: { organizationId, name: 'Java Full-Stack & Cloud (Demo)' },
    });

    const batchConfigs = [
      {
        code: 'DEMO-FS-B1',
        name: 'Full-Stack Demo Cohort A',
        mode: 'offline' as const,
        status: 'running' as const,
        startDate: utcDate(-35),
        endDate: utcDate(130),
      },
      {
        code: 'DEMO-FS-B2',
        name: 'Full-Stack Demo Cohort B',
        mode: 'hybrid' as const,
        status: 'running' as const,
        startDate: utcDate(-14),
        endDate: utcDate(150),
      },
    ];
    const batchIds: string[] = [];
    for (const b of batchConfigs) {
      const batch = await this.prisma.batch.upsert({
        where: { code: b.code },
        create: {
          organizationId,
          programId: program.id,
          code: b.code,
          name: b.name,
          mode: b.mode,
          status: b.status,
          startDate: b.startDate,
          endDate: b.endDate,
          capacity: 30,
        },
        update: { organizationId, name: b.name, status: b.status },
      });
      batchIds.push(batch.id);
      const lead = trainerProfiles[0];
      if (lead) {
        await this.prisma.batchTrainer.upsert({
          where: {
            batchId_trainerId_subject: {
              batchId: batch.id,
              trainerId: lead.id,
              subject: lead.subject,
            },
          },
          create: {
            batchId: batch.id,
            trainerId: lead.id,
            subject: lead.subject,
            role: 'lead',
          },
          update: {},
        });
      }
    }

    // Students
    const studentIds: string[] = [];
    for (const s of DEMO_STUDENTS) {
      const user = await this.prisma.user.upsert({
        where: { email: s.email },
        create: {
          organizationId,
          email: s.email,
          name: s.name,
          status: 'active',
          passwordHash: null,
        },
        update: { organizationId, name: s.name, status: 'active', deletedAt: null },
      });
      await this.prisma.userRole.upsert({
        where: { userId_roleId: { userId: user.id, roleId: studentRole.id } },
        create: { userId: user.id, roleId: studentRole.id },
        update: {},
      });
      const profile = await this.prisma.studentProfile.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
          studentCode: s.code,
          education: [
            {
              degree: 'B.E. Computer Science',
              institution: 'Demo Institute of Technology',
              year: 2026,
            },
          ],
        },
        update: {},
      });
      studentIds.push(profile.id);
      const batchId = batchIds[s.batchIndex]!;
      const existingMember = await this.prisma.batchMember.findFirst({
        where: { batchId, studentId: profile.id, isActive: true },
      });
      if (!existingMember) {
        await this.prisma.batchMember.create({
          data: { batchId, studentId: profile.id },
        });
      }
    }

    // Courses
    const courseSeeds = [
      { slug: 'demo-core-java', title: 'Core Java Foundations (Demo)', subject: 'Core Java' },
      { slug: 'demo-sql-databases', title: 'SQL & Relational Databases (Demo)', subject: 'SQL' },
      { slug: 'demo-web-engineering', title: 'Modern Web Engineering (Demo)', subject: 'Web' },
    ];
    for (const [idx, c] of courseSeeds.entries()) {
      const existingCourse = await this.prisma.course.findFirst({
        where: { organizationId, slug: c.slug },
      });
      if (!existingCourse) {
        const course = await this.prisma.course.create({
          data: {
            organizationId,
            slug: c.slug,
            title: c.title,
            description: `Simulated course material for ${c.title}.`,
            status: 'published',
            createdById: adminId,
            modules: {
              create: [
                {
                  title: 'Module 1: Fundamentals (Demo)',
                  position: 0,
                  lessons: {
                    create: [
                      {
                        title: `Introduction to ${c.subject} (Demo)`,
                        type: 'article',
                        position: 0,
                        durationSeconds: 900,
                        content: {
                          html: `<p>Welcome to this simulated demonstration lesson on <strong>${c.subject}</strong>.</p>`,
                          video: null,
                          questionId: null,
                        },
                      },
                      {
                        title: 'Core Concepts & Practice (Demo)',
                        type: 'article',
                        position: 1,
                        durationSeconds: 1200,
                        content: {
                          html: '<p>Explore key patterns and examples in this demo module.</p>',
                          video: null,
                          questionId: null,
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
        });
        await this.prisma.coursePublication.create({
          data: {
            courseId: course.id,
            scopeType: 'batch',
            scopeId: batchIds[idx % batchIds.length]!,
            publishedById: adminId,
          },
        });
      }
    }

    // Synthetic Placement Companies & Drives (clearly marked Demo, .invalid domains)
    const existingCompanies = await this.prisma.company.count({ where: { organizationId } });
    if (existingCompanies === 0) {
      const companies = [
        {
          slug: 'meridian-cloud-demo',
          code: 'DEMO-DRV-001',
          name: 'Meridian Cloud Systems (Demo)',
          industry: 'Cloud Infrastructure',
          website: 'https://meridian-cloud.demo.invalid',
          roleTitle: 'Associate Software Engineer (Demo)',
          ctc: '6.5 LPA (Sample)',
        },
        {
          slug: 'kaveri-fintech-demo',
          code: 'DEMO-DRV-002',
          name: 'Kaveri FinTech Labs (Demo)',
          industry: 'Financial Technology',
          website: 'https://kaveri-fintech.demo.invalid',
          roleTitle: 'Backend Java Developer (Demo)',
          ctc: '7.2 LPA (Sample)',
        },
        {
          slug: 'vindhya-analytics-demo',
          code: 'DEMO-DRV-003',
          name: 'Vindhya Analytics (Demo)',
          industry: 'Data Engineering',
          website: 'https://vindhya-analytics.demo.invalid',
          roleTitle: 'Junior Data Engineer (Demo)',
          ctc: '6.0 LPA (Sample)',
        },
      ];
      for (const comp of companies) {
        const company = await this.prisma.company.create({
          data: {
            organizationId,
            slug: comp.slug,
            name: comp.name,
            industry: comp.industry,
            website: comp.website,
            description: 'Simulated demonstration company record.',
            createdById: adminId,
          },
        });
        await this.prisma.placementDrive.create({
          data: {
            organizationId,
            companyId: company.id,
            code: comp.code,
            role: comp.roleTitle,
            packageText: comp.ctc,
            location: 'Bengaluru (Demo)',
            status: 'open',
            applyBy: utcDate(21),
            applyUrl: `${comp.website}/apply`,
            description: 'Simulated placement drive for demonstration purposes.',
            createdById: adminId,
          },
        });
      }
    }

    // Synthetic Assignments & Assessment
    const existingAssignments = await this.prisma.assignment.count({ where: { organizationId } });
    if (existingAssignments === 0) {
      await this.prisma.assignment.createMany({
        data: [
          {
            organizationId,
            title: 'Core Java OOP & Collections Lab (Demo)',
            description: 'Simulated programming assignment for Core Java.',
            subject: 'core-java',
            difficulty: 'intermediate',
            kind: 'mixed',
            instructions: 'Complete the sample exercises in this demonstration assignment.',
            estimatedMinutes: 45,
            passPercent: 50,
            programId: program.id,
            createdById: adminId,
          },
          {
            organizationId,
            title: 'SQL Joins & Indexing Practice (Demo)',
            description: 'Simulated relational query assignment.',
            subject: 'sql',
            difficulty: 'beginner',
            kind: 'mixed',
            instructions: 'Explore query patterns in this demonstration assignment.',
            estimatedMinutes: 30,
            passPercent: 50,
            programId: program.id,
            createdById: adminId,
          },
        ],
      });
    }

    const existingTests = await this.prisma.test.count({ where: { organizationId } });
    if (existingTests === 0) {
      await this.prisma.test.create({
        data: {
          organizationId,
          title: 'Weekly Java & SQL Assessment (Demo)',
          description: 'Simulated weekly assessment for demonstration.',
          kind: 'weekly',
          subject: 'core-java',
          instructions: 'Demonstration assessment.',
          status: 'published',
          settings: { durationMinutes: 30, maxAttempts: 1 },
          createdById: adminId,
        },
      });
    }

    // Synthetic Announcement
    const existingAnnouncements = await this.prisma.announcement.count({
      where: { organizationId },
    });
    if (existingAnnouncements === 0) {
      await this.prisma.announcement.create({
        data: {
          organizationId,
          title: 'Welcome to SI Academy Demo Mode',
          body: 'All students, batches, courses, and placement records shown here are simulated demonstration data.',
          audience: { roleKeys: [], batchIds: [], programIds: [] },
          status: 'active',
          startsAt: new Date(),
          createdById: adminId,
        },
      });
    }
  }
}
