import {IsInt, IsOptional, Min} from 'class-validator'

export class VoicemailConfig {
    // 0 means greetings only; no limit when unset
    @IsOptional()
    @IsInt()
    @Min(0)
        maxmsg?: number
}
