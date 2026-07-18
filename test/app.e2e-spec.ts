import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { NotificationBatchService } from '../src/notifications/notification-batch.service';
import { ensureTestDatabase, TEST_DB_NAME } from './setup-test-db';

describe('DohaInstitute API (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let adminToken: string;
  let managerToken: string;
  let employeeToken: string;
  let managerId: string;
  let employeeId: string;
  let organizationId: string;
  let departmentId: string;
  let otherDepartmentId: string;
  let projectId: string;
  let taskId: string;
  let unassignedTaskId: string;
  let notificationId: string;

  beforeAll(async () => {
    process.env.POSTGRES_DB = TEST_DB_NAME;
    await ensureTestDatabase();

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    prisma = app.get(PrismaService);

    await prisma.$executeRawUnsafe(
      `TRUNCATE TABLE "Notification", "ActivityEvent", "TaskAssignee", "Task", "Project", ` +
        `"DepartmentManager", "Department", "Organization", "User" CASCADE`,
    );

    // Bootstrap the very first admin directly - there's no API path to create
    // it, since POST /users itself requires an existing admin.
    const passwordHash = await bcrypt.hash('Password123!', 10);
    await prisma.user.create({
      data: { email: 'admin@test.dev', name: 'Test Admin', role: 'ADMIN', passwordHash },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  describe('Health', () => {
    it('reports the database as up', async () => {
      const res = await request(app.getHttpServer()).get('/health').expect(200);
      expect(res.body.data.status).toBe('ok');
      expect(res.body.data.info.database.status).toBe('up');
    });
  });

  describe('Auth', () => {
    it('rejects an unknown email', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'nobody@test.dev', password: 'whatever1' })
        .expect(401);
    });

    it('rejects the wrong password', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'admin@test.dev', password: 'wrongpassword' })
        .expect(401);
    });

    it('logs the admin in', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'admin@test.dev', password: 'Password123!' })
        .expect(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.accessToken).toBeDefined();
      expect(res.body.data.user.role).toBe('ADMIN');
      adminToken = res.body.data.accessToken;
    });
  });

  describe('Users', () => {
    it('rejects unauthenticated access', async () => {
      await request(app.getHttpServer()).get('/users').expect(401);
    });

    it('creates a manager', async () => {
      const res = await request(app.getHttpServer())
        .post('/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ email: 'manager@test.dev', password: 'Password123!', name: 'Test Manager', role: 'MANAGER' })
        .expect(201);
      managerId = res.body.data.id;
      expect(res.body.data.passwordHash).toBeUndefined();
    });

    it('creates an employee', async () => {
      const res = await request(app.getHttpServer())
        .post('/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ email: 'employee@test.dev', password: 'Password123!', name: 'Test Employee', role: 'EMPLOYEE' })
        .expect(201);
      employeeId = res.body.data.id;
    });

    it('rejects a duplicate email with 409', async () => {
      await request(app.getHttpServer())
        .post('/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ email: 'employee@test.dev', password: 'Password123!', name: 'Dup', role: 'EMPLOYEE' })
        .expect(409);
    });

    it('rejects an invalid payload with 400', async () => {
      await request(app.getHttpServer())
        .post('/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ email: 'not-an-email', password: 'short', name: '', role: 'NOT_A_ROLE' })
        .expect(400);
    });

    it("logs the manager and employee in now that they exist", async () => {
      const managerLogin = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'manager@test.dev', password: 'Password123!' })
        .expect(200);
      managerToken = managerLogin.body.data.accessToken;

      const employeeLogin = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'employee@test.dev', password: 'Password123!' })
        .expect(200);
      employeeToken = employeeLogin.body.data.accessToken;
    });

    it('forbids non-admins from listing users', async () => {
      await request(app.getHttpServer())
        .get('/users')
        .set('Authorization', `Bearer ${managerToken}`)
        .expect(403);
    });
  });

  describe('Organizations', () => {
    it('forbids non-admins from creating an organization', async () => {
      await request(app.getHttpServer())
        .post('/organizations')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ name: 'Should Fail Corp' })
        .expect(403);
    });

    it('admin creates an organization', async () => {
      const res = await request(app.getHttpServer())
        .post('/organizations')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Acme Corp' })
        .expect(201);
      organizationId = res.body.data.id;
    });

    it('404s on an organization that does not exist', async () => {
      await request(app.getHttpServer())
        .get('/organizations/00000000-0000-0000-0000-000000000000')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);
    });
  });

  describe('Departments', () => {
    it('admin creates two departments', async () => {
      const dept = await request(app.getHttpServer())
        .post('/departments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Engineering', organizationId })
        .expect(201);
      departmentId = dept.body.data.id;

      const otherDept = await request(app.getHttpServer())
        .post('/departments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Finance', organizationId })
        .expect(201);
      otherDepartmentId = otherDept.body.data.id;
    });

    it('manager sees no departments before being assigned', async () => {
      const res = await request(app.getHttpServer())
        .get('/departments')
        .set('Authorization', `Bearer ${managerToken}`)
        .expect(200);
      expect(res.body.data).toHaveLength(0);
    });

    it('manager cannot read a department before assignment', async () => {
      await request(app.getHttpServer())
        .get(`/departments/${departmentId}`)
        .set('Authorization', `Bearer ${managerToken}`)
        .expect(403);
    });

    it('admin assigns the manager to Engineering only', async () => {
      await request(app.getHttpServer())
        .post(`/users/${managerId}/departments/${departmentId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(201);
    });

    it('manager now sees exactly the department they manage', async () => {
      const res = await request(app.getHttpServer())
        .get('/departments')
        .set('Authorization', `Bearer ${managerToken}`)
        .expect(200);
      expect(res.body.data.map((d: { id: string }) => d.id)).toEqual([departmentId]);
    });

    it('manager can read and update their own department', async () => {
      await request(app.getHttpServer())
        .get(`/departments/${departmentId}`)
        .set('Authorization', `Bearer ${managerToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .patch(`/departments/${departmentId}`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ name: 'Engineering & Platform' })
        .expect(200);
    });

    it('manager is forbidden from the department they do not manage', async () => {
      await request(app.getHttpServer())
        .get(`/departments/${otherDepartmentId}`)
        .set('Authorization', `Bearer ${managerToken}`)
        .expect(403);
    });

    it('manager cannot delete a department (admin-only)', async () => {
      await request(app.getHttpServer())
        .delete(`/departments/${departmentId}`)
        .set('Authorization', `Bearer ${managerToken}`)
        .expect(403);
    });

    it('employee is forbidden from any department route', async () => {
      await request(app.getHttpServer())
        .get('/departments')
        .set('Authorization', `Bearer ${employeeToken}`)
        .expect(403);
    });
  });

  describe('Projects', () => {
    it('manager creates a project in their own department', async () => {
      const res = await request(app.getHttpServer())
        .post('/projects')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ name: 'Platform Rewrite', departmentId })
        .expect(201);
      projectId = res.body.data.id;
    });

    it('manager is forbidden from creating a project in a department they do not manage', async () => {
      await request(app.getHttpServer())
        .post('/projects')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ name: 'Should Fail', departmentId: otherDepartmentId })
        .expect(403);
    });

    it('employee has no project-level access at all', async () => {
      await request(app.getHttpServer())
        .get('/projects')
        .set('Authorization', `Bearer ${employeeToken}`)
        .expect(403);
    });

    it('manager updates the project (fires an activity event)', async () => {
      await request(app.getHttpServer())
        .patch(`/projects/${projectId}`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ name: 'Platform Rewrite v2' })
        .expect(200);
    });
  });

  describe('Tasks', () => {
    it('manager creates two tasks', async () => {
      const task = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ title: 'Set up CI', projectId })
        .expect(201);
      taskId = task.body.data.id;

      const unassigned = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ title: 'Unassigned task', projectId })
        .expect(201);
      unassignedTaskId = unassigned.body.data.id;
    });

    it('employee sees no tasks before assignment', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks')
        .set('Authorization', `Bearer ${employeeToken}`)
        .expect(200);
      expect(res.body.data).toHaveLength(0);
    });

    it('manager assigns the employee to one task', async () => {
      await request(app.getHttpServer())
        .post(`/users/${employeeId}/tasks/${taskId}`)
        .set('Authorization', `Bearer ${managerToken}`)
        .expect(201);
    });

    it('employee now sees exactly the task they are assigned to', async () => {
      const res = await request(app.getHttpServer())
        .get('/tasks')
        .set('Authorization', `Bearer ${employeeToken}`)
        .expect(200);
      expect(res.body.data.map((t: { id: string }) => t.id)).toEqual([taskId]);
    });

    it('employee can read and update their assigned task', async () => {
      await request(app.getHttpServer())
        .get(`/tasks/${taskId}`)
        .set('Authorization', `Bearer ${employeeToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .patch(`/tasks/${taskId}`)
        .set('Authorization', `Bearer ${employeeToken}`)
        .send({ status: 'IN_PROGRESS' })
        .expect(200);
    });

    it('employee is forbidden from a task they are not assigned to', async () => {
      await request(app.getHttpServer())
        .get(`/tasks/${unassignedTaskId}`)
        .set('Authorization', `Bearer ${employeeToken}`)
        .expect(403);
    });

    it('employee cannot delete a task (manager/admin-only)', async () => {
      await request(app.getHttpServer())
        .delete(`/tasks/${taskId}`)
        .set('Authorization', `Bearer ${employeeToken}`)
        .expect(403);
    });

    it('admin can reach any task regardless of assignment', async () => {
      await request(app.getHttpServer())
        .get(`/tasks/${unassignedTaskId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
    });
  });

  describe('Notifications', () => {
    it('aggregates the project/task updates once flushed', async () => {
      // The real cron runs every NOTIFICATION_BATCH_INTERVAL_MINUTES - forcing
      // a flush here keeps the test fast and deterministic instead of waiting.
      const batchService = app.get(NotificationBatchService);
      await batchService.flush();

      const res = await request(app.getHttpServer())
        .get('/notifications')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(res.body.data.length).toBeGreaterThan(0);
      notificationId = res.body.data[0].id;
    });

    it('lets the owner mark their notification read', async () => {
      await request(app.getHttpServer())
        .patch(`/notifications/${notificationId}/read`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
    });

    it("forbids marking a different user's notification read", async () => {
      await request(app.getHttpServer())
        .patch(`/notifications/${notificationId}/read`)
        .set('Authorization', `Bearer ${managerToken}`)
        .expect(403);
    });
  });

  describe('Cleanup', () => {
    it('manager unassigns the employee from the task', async () => {
      await request(app.getHttpServer())
        .delete(`/users/${employeeId}/tasks/${taskId}`)
        .set('Authorization', `Bearer ${managerToken}`)
        .expect(204);
    });

    it('admin deletes the department, cascading its projects and tasks', async () => {
      await request(app.getHttpServer())
        .delete(`/departments/${departmentId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .get(`/projects/${projectId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);
    });
  });
});
