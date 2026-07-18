import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { HierarchyGuard } from '../common/guards/hierarchy.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Resource } from '../common/decorators/resource.decorator';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';

@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard, HierarchyGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post()
  @Roles(Role.ADMIN)
  create(@Body() dto: CreateUserDto) {
    return this.usersService.create(dto);
  }

  @Get()
  @Roles(Role.ADMIN)
  findAll() {
    return this.usersService.findAll();
  }

  @Post(':userId/departments/:departmentId')
  @Roles(Role.ADMIN)
  assignManager(@Param('userId') userId: string, @Param('departmentId') departmentId: string) {
    return this.usersService.assignManagerToDepartment(userId, departmentId);
  }

  @Delete(':userId/departments/:departmentId')
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  unassignManager(@Param('userId') userId: string, @Param('departmentId') departmentId: string) {
    return this.usersService.unassignManagerFromDepartment(userId, departmentId);
  }

  @Post(':userId/tasks/:taskId')
  @Roles(Role.ADMIN, Role.MANAGER)
  @Resource('task', 'taskId')
  assignEmployee(@Param('userId') userId: string, @Param('taskId') taskId: string) {
    return this.usersService.assignEmployeeToTask(userId, taskId);
  }

  @Delete(':userId/tasks/:taskId')
  @Roles(Role.ADMIN, Role.MANAGER)
  @Resource('task', 'taskId')
  @HttpCode(HttpStatus.NO_CONTENT)
  unassignEmployee(@Param('userId') userId: string, @Param('taskId') taskId: string) {
    return this.usersService.unassignEmployeeFromTask(userId, taskId);
  }
}
