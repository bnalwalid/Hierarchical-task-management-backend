import { PartialType, PickType } from '@nestjs/mapped-types';
import { CreateDepartmentDto } from './create-department.dto';

export class UpdateDepartmentDto extends PartialType(PickType(CreateDepartmentDto, ['name'] as const)) {}
