import 'dotenv/config';
import { PrismaClient, Role, TaskStatus } from '@prisma/client';
import { randomUUID } from 'crypto';
import * as bcrypt from 'bcrypt';
import { buildDatabaseUrl } from '../src/config/database-url';

const prisma = new PrismaClient({ datasources: { db: { url: buildDatabaseUrl() } } });

const SCALE = parseFloat(process.env.SEED_SCALE ?? '1.0');
const SMALL_CHUNK = 20000;
const TASK_CHUNK = 50000;
const SEED_PASSWORD = 'Password123!';

const TASKS_TO_ASSIGN_PER_PROJECT = 2;

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function scaled(min: number, max: number): number {
  return Math.max(1, Math.round(randInt(min, max) * SCALE));
}

async function bulkInsert<T extends Record<string, unknown>>(
  table: 'department' | 'project' | 'user' | 'departmentManager' | 'taskAssignee',
  rows: T[],
  chunkSize = SMALL_CHUNK,
): Promise<void> {
  for (let i = 0; i < rows.length; i += chunkSize) {
    const batch = rows.slice(i, i + chunkSize);
    await (prisma[table] as any).createMany({ data: batch, skipDuplicates: true });
  }
}

async function insertTasks(
  rows: { id: string; title: string; projectId: string; status: TaskStatus }[],
): Promise<void> {
  for (let i = 0; i < rows.length; i += TASK_CHUNK) {
    const batch = rows.slice(i, i + TASK_CHUNK);
    const ids = batch.map((r) => r.id);
    const titles = batch.map((r) => r.title);
    const projectIds = batch.map((r) => r.projectId);
    const statuses = batch.map((r) => r.status as string);

    await prisma.$executeRaw`
      INSERT INTO "Task" (id, title, "projectId", status, "updatedAt")
      SELECT t.id, t.title, t."projectId", t.status::"TaskStatus", now()
      FROM unnest(${ids}::text[], ${titles}::text[], ${projectIds}::text[], ${statuses}::text[])
        AS t(id, title, "projectId", status)
    `;
  }
}

async function main() {
  const start = Date.now();
  const departmentCount = Math.max(1, Math.round(100 * SCALE));

  console.log(`Seeding at SEED_SCALE=${SCALE} (~${departmentCount} departments)`);

  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10);

  const organization = await prisma.organization.create({
    data: { name: 'Qatar Holdings Group' },
  });

  const admin = await prisma.user.create({
    data: { email: 'admin@dohainstitute.dev', name: 'Root Admin', role: Role.ADMIN, passwordHash },
  });

  const managerCount = Math.max(1, Math.round(departmentCount * 0.7));
  const employeeCount = departmentCount * 5;

  const managers = Array.from({ length: managerCount }, (_, i) => ({
    id: randomUUID(),
    email: `manager${i}@dohainstitute.dev`,
    name: `Manager ${i}`,
    role: Role.MANAGER,
    passwordHash,
  }));

  const employees = Array.from({ length: employeeCount }, (_, i) => ({
    id: randomUUID(),
    email: `employee${i}@dohainstitute.dev`,
    name: `Employee ${i}`,
    role: Role.EMPLOYEE,
    passwordHash,
  }));

  await bulkInsert('user', managers);
  await bulkInsert('user', employees);
  console.log(`Users seeded: 1 admin, ${managers.length} managers, ${employees.length} employees`);

  const departments = Array.from({ length: departmentCount }, (_, d) => ({
    id: randomUUID(),
    name: `Department ${d + 1}`,
    organizationId: organization.id,
  }));
  await bulkInsert('department', departments);

  const departmentManagerRows = departments.flatMap((dept, d) => {
    const rows = [{ id: randomUUID(), userId: managers[d % managers.length].id, departmentId: dept.id }];
    if (managers.length > 1) {
      rows.push({
        id: randomUUID(),
        userId: managers[(d + 1) % managers.length].id,
        departmentId: dept.id,
      });
    }
    return rows;
  });
  await bulkInsert('departmentManager', departmentManagerRows);

  const projectBuffer: { id: string; name: string; departmentId: string }[] = [];
  const taskBuffer: { id: string; title: string; projectId: string; status: TaskStatus }[] = [];
  const assigneeBuffer: { id: string; userId: string; taskId: string }[] = [];

  let projectTotal = 0;
  let taskTotal = 0;
  let assigneeTotal = 0;

  for (let d = 0; d < departments.length; d++) {
    const dept = departments[d];
    const projectCount = scaled(50, 80);

    for (let p = 0; p < projectCount; p++) {
      const project = { id: randomUUID(), name: `Project ${d + 1}-${p + 1}`, departmentId: dept.id };
      projectBuffer.push(project);
      projectTotal++;

      const taskCount = scaled(100, 200);
      for (let t = 0; t < taskCount; t++) {
        const taskId = randomUUID();
        taskBuffer.push({
          id: taskId,
          title: `Task ${t + 1} - ${project.name}`,
          projectId: project.id,
          status: TaskStatus.TODO,
        });
        taskTotal++;

        if (t < TASKS_TO_ASSIGN_PER_PROJECT) {
          const assigneeCount = randInt(1, 3);
          for (let a = 0; a < assigneeCount; a++) {
            const employee = employees[randInt(0, employees.length - 1)];
            assigneeBuffer.push({ id: randomUUID(), userId: employee.id, taskId });
            assigneeTotal++;
          }
        }
      }

      if (
        projectBuffer.length >= SMALL_CHUNK ||
        taskBuffer.length >= TASK_CHUNK ||
        assigneeBuffer.length >= SMALL_CHUNK
      ) {
        await bulkInsert('project', projectBuffer.splice(0, projectBuffer.length));
        await insertTasks(taskBuffer.splice(0, taskBuffer.length));
        await bulkInsert('taskAssignee', assigneeBuffer.splice(0, assigneeBuffer.length));
      }
    }

    if ((d + 1) % 10 === 0 || d === departments.length - 1) {
      console.log(
        `[${d + 1}/${departments.length}] departments generated - ${projectTotal} projects, ` +
          `${taskTotal} tasks (elapsed ${((Date.now() - start) / 1000).toFixed(1)}s)`,
      );
    }
  }

  await bulkInsert('project', projectBuffer);
  await insertTasks(taskBuffer);
  await bulkInsert('taskAssignee', assigneeBuffer);

  const elapsed = ((Date.now() - start) / 1000).toFixed(1);
  console.log(
    `Done in ${elapsed}s - 1 org, ${departments.length} departments, ${projectTotal} projects, ` +
      `${taskTotal} tasks, ${assigneeTotal} task assignments seeded.`,
  );
  console.log(`All seeded users share the password "${SEED_PASSWORD}". Admin: ${admin.email}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
