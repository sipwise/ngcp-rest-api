import {ApiProperty} from '@nestjs/swagger'
import {Type} from 'class-transformer'
import {IsArray, IsEnum, IsInt, IsString, ValidateNested} from 'class-validator'

import {CanBeNull} from '~/decorators/can-be-null.decorator'
import {internal} from '~/entities'
import {StatisticsProblemType, StatisticsSystemStatus} from '~/entities/internal/statistics.internal.entity'

export class StatisticsSystemProblemResponseDto {
    @IsEnum(StatisticsProblemType)
    @ApiProperty({
        enum: StatisticsProblemType,
        description: '`node` for a problem of one host, `cluster` for a problem of a node pair',
    })
        type: StatisticsProblemType

    @IsString()
    @ApiProperty({description: 'Node pair of the problem, e.g. sp'})
        blade: string

    @CanBeNull()
    @IsString()
    @ApiProperty({type: String, nullable: true, description: 'Host of the problem, null for cluster problems'})
        host: string | null

    @IsString()
    @ApiProperty({description: 'Checked service, e.g. mysql_replication'})
        service: string

    @IsString()
    @ApiProperty({description: 'Description of the problem'})
        error: string

    constructor(problem: internal.StatisticsSystemProblem) {
        this.type = problem.type
        this.blade = problem.blade
        this.host = problem.host
        this.service = problem.service
        this.error = problem.error
    }
}

export class StatisticsSystemResponseDto {
    @CanBeNull()
    @IsEnum(StatisticsSystemStatus)
    @ApiProperty({
        enum: StatisticsSystemStatus,
        nullable: true,
        description: 'Overall platform status reported by ngcp-collective-check, null if the check is not installed (CE platforms) or fails',
    })
        status: StatisticsSystemStatus | null

    @IsArray()
    @ValidateNested({each: true})
    @Type(() => StatisticsSystemProblemResponseDto)
    @ApiProperty({
        type: [StatisticsSystemProblemResponseDto],
        description: 'Problems reported by ngcp-collective-check, empty if the status is ok or null',
    })
        problems: StatisticsSystemProblemResponseDto[]

    @IsInt()
    @ApiProperty({description: 'Number of domains with emergency mode enabled'})
        emergency_mode_domains: number

    constructor(entity: internal.StatisticsSystem) {
        this.status = entity.status
        this.problems = entity.problems.map(problem => new StatisticsSystemProblemResponseDto(problem))
        this.emergency_mode_domains = entity.emergencyModeDomains
    }
}
