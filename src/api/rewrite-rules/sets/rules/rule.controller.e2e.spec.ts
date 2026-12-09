import {INestApplication} from '@nestjs/common'
import {Test} from '@nestjs/testing'
import request from 'supertest'
import {In, MoreThanOrEqual} from 'typeorm'

import {RewriteRuleResponseDto} from './dto/rule-response.dto'
import {RewriteRuleModule} from './rule.module'

import {RewriteRuleSetModule} from '~/api/rewrite-rules/sets/set.module'
import {AppModule} from '~/app.module'
import {AppService} from '~/app.service'
import {setupApp} from '~/app.setup'
import {AuthService} from '~/auth/auth.service'
import {RbacRole} from '~/config/constants.config'
import {db} from '~/entities'
import {RewriteRuleDirection, RewriteRuleField} from '~/entities/internal/rewrite-rule.internal.entity'
import {ErrorEntry} from '~/helpers/errors.helper'
import {Operation as PatchOperation} from '~/helpers/patch.helper'

type RuleSetPost = {
    name: string
    reseller_id: number
    description: string
}

type RulePost = {
    set_id: number
    match_pattern: string,
    replace_pattern: string,
    description: string,
    field: RewriteRuleField,
    direction: RewriteRuleDirection,
    priority: number
    enabled: boolean
}

describe('Rewrite Rule', () => {
    let app: INestApplication
    let appService: AppService
    let authService: AuthService
    let authHeader: [string, string]
    let createdSetIds: number[] = []
    let createdRuleIds: number[] = []
    const creds = {username: `mockAdminUser${process.env.JEST_WORKER_ID}`, password: 'mockAdminPass'}
    const startedAt = Date.now() / 1000
    const suffix = `_${process.env.JEST_WORKER_ID}_${Date.now().toString(36).slice(-4)}`

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [RewriteRuleModule, RewriteRuleSetModule, AppModule],
        })
            .compile()

        appService = moduleRef.get<AppService>(AppService)
        authService = moduleRef.get<AuthService>(AuthService)

        createdSetIds = []
        createdRuleIds = []

        app = moduleRef.createNestApplication()

        app.setGlobalPrefix('api')
        setupApp(app)

        await app.init()

        await db.billing.Admin.delete({login: creds.username})
        const adminRole = await db.billing.AclRole.findOneByOrFail({role: RbacRole.admin})
        await db.billing.Admin.insert({
            reseller_id: 1,
            login: creds.username,
            saltedpass: 'mockAdminSaltedpass',
            saltedpass_modify_timestamp: new Date(),
            role_id: adminRole.id,
            is_master: true,
            is_superuser: true,
            is_system: false,
            is_ccare: false,
            lawful_intercept: false,
            is_active: true,
            read_only: false,
            show_passwords: true,
            call_data: true,
            billing_data: true,
            can_reset_password: true,
            enable_2fa: false,
            show_otp_registration_info: false,
        })
    })

    afterAll(async () => {
        await app.close()
    })

    it('should be defined', () => {
        expect(app).toBeDefined()
    })

    it('db connection', () => {
        expect(appService.isDbInitialised).toBe(true)
        expect(appService.isDbAvailable).toBe(true)
    })

    it('mock authService.compareBcryptPassword', async () => {
        jest.spyOn(authService, 'compareBcryptPassword').mockImplementation(() => Promise.resolve(true))
        expect(await authService.compareBcryptPassword('123', '456')).toBe(true)
    })

    it('obtain auth token', async () => {
        const response = await request(app.getHttpServer())
            .post('/api/auth/jwt')
            .set('Accept', 'application/json')
            .set('Content-Type', 'application/json')
            .send(creds)
        expect(response.status).toEqual(201)
        expect(response.body['access_token']).toBeDefined()
        authHeader = ['Authorization', 'Bearer ' + response.body['access_token']]
    })

    describe('', () => { // main tests block
        describe('POST', () => {
            const ruleset1: RuleSetPost = {
                name: `test_ruleset1${suffix}`,
                reseller_id: 1,
                description: 'test_ruleset1 description',
            }
            const ruleset2: RuleSetPost = {
                name: `test_ruleset2${suffix}`,
                reseller_id: 1,
                description: 'test_ruleset2 description',
            }
            it('create set test_ruleset1', async () => {
                const response = await request(app.getHttpServer())
                    .post('/api/rewrite-rules/sets')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send(ruleset1)
                expect(response.status).toEqual(201)
                createdSetIds.push(+response.body.data[0].id)
            })
            it('create set test_ruleset2', async () => {
                const response = await request(app.getHttpServer())
                    .post('/api/rewrite-rules/sets')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send(ruleset2)
                expect(response.status).toEqual(201)
                createdSetIds.push(+response.body.data[0].id)
            })

            it('create rule 1', async () => {
                const rule1: RulePost = {
                    set_id: createdSetIds[0],
                    description: 'test_rule1 description',
                    priority: 100,
                    direction: RewriteRuleDirection.In,
                    replace_pattern: 'foo',
                    match_pattern: 'bar',
                    field: RewriteRuleField.Callee,
                    enabled: true,
                }
                const response = await request(app.getHttpServer())
                    .post('/api/rewrite-rules/sets/rules')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send(rule1)
                expect(response.status).toEqual(201)
                createdRuleIds.push(+response.body.data[0].id)
            })

            it('create rule 2', async () => {

                const rule2: RulePost = {
                    set_id: createdSetIds[1],
                    description: 'test_rule2 description',
                    priority: 200,
                    direction: RewriteRuleDirection.In,
                    replace_pattern: 'foo',
                    match_pattern: 'bar',
                    field: RewriteRuleField.Callee,
                    enabled: false,
                }
                const response = await request(app.getHttpServer())
                    .post('/api/rewrite-rules/sets/rules')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send(rule2)
                expect(response.status).toEqual(201)
                createdRuleIds.push(+response.body.data[0].id)
            })

            it('create rule 3', async () => {
                const rule3: RulePost = {
                    set_id: createdSetIds[1],
                    description: 'test_rule3 description',
                    priority: 300,
                    direction: RewriteRuleDirection.In,
                    replace_pattern: 'foo',
                    match_pattern: 'bar',
                    field: RewriteRuleField.Callee,
                    enabled: true,
                }
                const response = await request(app.getHttpServer())
                    .post('/api/rewrite-rules/sets/rules')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send(rule3)
                expect(response.status).toEqual(201)
                createdRuleIds.push(+response.body.data[0].id)
            })
        })

        describe('GET', () => {
            it('read created rule 1', async () => {
                const response = await request(app.getHttpServer())
                    .get(`/api/rewrite-rules/sets/rules/${createdRuleIds[0]}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(200)
                const rule: RewriteRuleResponseDto = response.body
                expect(rule.set_id).toEqual(createdSetIds[0])
                expect(rule.description).toEqual('test_rule1 description')
                expect(rule.priority).toEqual(100)
                expect(rule.enabled).toEqual(true)
            })
            it('read created rule 2', async () => {
                const response = await request(app.getHttpServer())
                    .get(`/api/rewrite-rules/sets/${createdSetIds[1]}/rules/${createdRuleIds[1]}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(200)
                const rule: RewriteRuleResponseDto = response.body
                expect(rule.set_id).toEqual(createdSetIds[1])
                expect(rule.description).toEqual('test_rule2 description')
                expect(rule.priority).toEqual(200)
                expect(rule.enabled).toEqual(false)
            })
            it('read rules list of a set', async () => {
                const response = await request(app.getHttpServer())
                    .get(`/api/rewrite-rules/sets/${createdSetIds[1]}/rules`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(200)
                expect(response.body.total_count).toEqual(2)
                const ids = response.body.data.map((r: {id: number}) => +r.id).sort((a: number, b: number) => a - b)
                expect(ids).toEqual([createdRuleIds[1], createdRuleIds[2]].sort((a, b) => a - b))
            })
            it('read rules list filtered by set', async () => {
                const response = await request(app.getHttpServer())
                    .get(`/api/rewrite-rules/sets/rules?set_id=${createdSetIds[1]}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(200)
                expect(response.body.total_count).toEqual(2)
                const ids = response.body.data.map((r: {id: number}) => +r.id).sort((a: number, b: number) => a - b)
                expect(ids).toEqual([createdRuleIds[1], createdRuleIds[2]].sort((a, b) => a - b))
            })
            it('read non-existing rule', async () => {
                const response = await request(app.getHttpServer())
                    .get('/api/rewrite-rules/rules/999911111122')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(404)
            })
        })

        describe('PUT', () => {
            it('update rule test_rule1 > test_rule_foo', async () => {
                const rulefoo: RulePost = {
                    set_id: createdSetIds[0],
                    description: 'test_rule_foo description',
                    priority: 101,
                    direction: RewriteRuleDirection.In,
                    replace_pattern: 'foo',
                    match_pattern: 'bar',
                    field: RewriteRuleField.Callee,
                    enabled: true,
                }
                const response = await request(app.getHttpServer())
                    .put(`/api/rewrite-rules/sets/${createdSetIds[0]}/rules/${createdRuleIds[0]}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send(rulefoo)
                expect(response.status).toEqual(204)
            })
            it('read updated rule', async () => {
                const response = await request(app.getHttpServer())
                    .get(`/api/rewrite-rules/sets/${createdSetIds[0]}/rules/${createdRuleIds[0]}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(200)
                const ruleset: RewriteRuleResponseDto = response.body
                expect(ruleset.description).toEqual('test_rule_foo description')
            })
            it('update non-existing rule', async () => {
                const rulefoo: RulePost = {
                    set_id: createdSetIds[1],
                    description: 'test_rule_foo description',
                    direction: RewriteRuleDirection.In,
                    replace_pattern: 'foo',
                    match_pattern: 'bar',
                    field: RewriteRuleField.Callee,
                    enabled: true,
                    priority:101,
                }
                const response = await request(app.getHttpServer())
                    .put('/api/rewrite-rules/sets/rules/999911111122')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send(rulefoo)
                expect(response.status).toEqual(404)
            })
        })

        describe('PATCH', () => {
            const patch: PatchOperation[] = [
                {
                    op: 'replace',
                    path: '/description',
                    value: 'test_rule5 description',
                },
            ]
            it('adjust rule 3 -> 5', async () => {
                const response = await request(app.getHttpServer())
                    .patch(`/api/rewrite-rules/sets/rules/${createdRuleIds[2]}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json-patch+json')
                    .send(patch)
                expect(response.status).toEqual(204)
            })
            it('read updated rule  5', async () => {
                const response = await request(app.getHttpServer())
                    .get(`/api/rewrite-rules/sets/rules/${createdRuleIds[2]}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(200)
                const ruleset: RewriteRuleResponseDto = response.body
                expect(ruleset.description).toEqual('test_rule5 description')
            })
            it('adjust non-existing rule', async () => {
                const response = await request(app.getHttpServer())
                    .patch('/api/rewrite-rules/sets/rules/999911111122')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json-patch+json')
                    .send(patch)
                expect(response.status).toEqual(404)
            })
        })

        describe('move', () => {
            let moveSetId: number
            let otherSetId: number
            // in/callee rules ruleA (10), ruleB (20) with identical patterns, ruleC (30);
            // other direction ruleOut (15), other field ruleCaller (25)
            let ruleA: number
            let ruleB: number
            let ruleC: number
            let ruleOut: number
            let ruleCaller: number

            const priorityOf = async (id: number): Promise<number> =>
                (await db.provisioning.VoipRewriteRule.findOneByOrFail({id})).priority

            const dialplanPriorities = async (): Promise<number[]> => {
                const set = await db.provisioning.VoipRewriteRuleSet.findOneByOrFail({id: moveSetId})
                const rows: {pr: number}[] = await db.provisioning.VoipRewriteRule.query(
                    'SELECT pr FROM kamailio.dialplan WHERE dpid = ?',
                    [set.callee_in_dpid],
                )
                return rows.map(row => +row.pr).sort((a, b) => a - b)
            }

            const postMove = (path: string, direction: string): request.Test =>
                request(app.getHttpServer())
                    .post(`/api/rewrite-rules/sets/${path}/move`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send({direction})

            const createSet = async (name: string): Promise<number> => {
                const response = await request(app.getHttpServer())
                    .post('/api/rewrite-rules/sets')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .set('Prefer', 'return=representation')
                    .send({name: `${name}${suffix}`, reseller_id: 1, description: `${name} description`})
                expect(response.status).toEqual(201)
                createdSetIds.push(+response.body.data[0].id)
                return +response.body.data[0].id
            }

            const createRule = async (
                priority: number,
                match: string,
                direction = RewriteRuleDirection.In,
                field = RewriteRuleField.Callee,
            ): Promise<number> => {
                const rule: RulePost = {
                    set_id: moveSetId,
                    description: `move rule ${priority}`,
                    priority,
                    direction,
                    replace_pattern: 'foo',
                    match_pattern: match,
                    field,
                    enabled: true,
                }
                const response = await request(app.getHttpServer())
                    .post('/api/rewrite-rules/sets/rules')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .set('Prefer', 'return=representation')
                    .send(rule)
                expect(response.status).toEqual(201)
                createdRuleIds.push(+response.body.data[0].id)
                return +response.body.data[0].id
            }

            it('create fixtures', async () => {
                moveSetId = await createSet('test_move_set')
                otherSetId = await createSet('test_move_other_set')
                ruleA = await createRule(10, 'same')
                ruleB = await createRule(20, 'same')
                ruleC = await createRule(30, 'other')
                ruleOut = await createRule(15, 'out', RewriteRuleDirection.Out)
                ruleCaller = await createRule(25, 'caller', RewriteRuleDirection.In, RewriteRuleField.Caller)
                expect(await dialplanPriorities()).toEqual([10, 20, 30])
            })
            it('move a rule up', async () => {
                const response = await postMove(`rules/${ruleB}`, 'up')
                expect(response.status).toEqual(200)
                const rule: RewriteRuleResponseDto = response.body
                expect(rule.id).toEqual(ruleB)
                expect(rule.priority).toEqual(10)
                expect(await priorityOf(ruleA)).toEqual(20)
                expect(await priorityOf(ruleC)).toEqual(30)
                expect(await priorityOf(ruleOut)).toEqual(15)
                expect(await priorityOf(ruleCaller)).toEqual(25)
            })
            it('keeps one dialplan row per priority for rules with identical patterns', async () => {
                expect(await dialplanPriorities()).toEqual([10, 20, 30])
            })
            it('journal both moved rules as update', async () => {
                const journals = await db.billing.Journal.find({
                    where: {username: creds.username, resource_id: In([ruleA, ruleB]), timestamp: MoreThanOrEqual(startedAt)},
                    order: {id: 'DESC'},
                    take: 2,
                })
                expect(journals.map(j => [j.resource_id, j.operation, j.resource_name]).sort()).toEqual([
                    [ruleA, 'update', 'rewrite-rules/sets/rules'],
                    [ruleB, 'update', 'rewrite-rules/sets/rules'],
                ].sort())
                expect(journals[0].tx_id).toEqual(journals[1].tx_id)
                const priorities = journals.map(j => [j.resource_id, (JSON.parse(String(j.content)) as RewriteRuleResponseDto).priority])
                expect(priorities.sort()).toEqual([[ruleA, 20], [ruleB, 10]].sort())
            })
            it('move a rule down in the set path', async () => {
                const response = await postMove(`${moveSetId}/rules/${ruleA}`, 'down')
                expect(response.status).toEqual(200)
                expect(response.body.priority).toEqual(30)
                expect(await priorityOf(ruleC)).toEqual(20)
                expect(await dialplanPriorities()).toEqual([10, 20, 30])
            })
            it('fail to move the first rule up', async () => {
                const response = await postMove(`rules/${ruleB}`, 'up')
                expect(response.status).toEqual(422)
                expect((response.body.errors as ErrorEntry[]).map(e => [e.pointer, e.code])).toEqual([['/direction', 'REWRITE_RULE_CANNOT_MOVE']])
            })
            it('fail to move the last rule down', async () => {
                const response = await postMove(`rules/${ruleA}`, 'down')
                expect(response.status).toEqual(422)
                expect(response.body.errorCode).toEqual('REWRITE_RULE_CANNOT_MOVE')
                expect(await priorityOf(ruleA)).toEqual(30)
            })
            it('fail to move with an invalid direction', async () => {
                const response = await postMove(`rules/${ruleA}`, 'left')
                expect(response.status).toEqual(422)
                expect((response.body.errors as ErrorEntry[]).map(e => e.pointer)).toEqual(['/direction'])
            })
            it('fail to move a non-existing rule', async () => {
                const response = await postMove('rules/999911111122', 'up')
                expect(response.status).toEqual(404)
            })
            it('fail to move a rule of another set than the path set', async () => {
                const response = await postMove(`${otherSetId}/rules/${ruleA}`, 'up')
                expect(response.status).toEqual(404)
                expect(await priorityOf(ruleA)).toEqual(30)
            })
            it('fail to move a rule past a tied rule onto a used priority', async () => {
                // legacy data: ruleC ties with ruleA (20), priority 19 is used
                await db.provisioning.VoipRewriteRule.update(ruleA, {priority: 20})
                await db.provisioning.VoipRewriteRule.update(ruleB, {priority: 19})
                const response = await postMove(`rules/${ruleC}`, 'up')
                expect(response.status).toEqual(422)
                expect((response.body.errors as ErrorEntry[]).map(e => [e.pointer, e.code])).toEqual([['/direction', 'REWRITE_RULE_PRIORITY_ALREADY_EXISTS']])
                expect(await priorityOf(ruleC)).toEqual(20)
            })
            it('move a rule up past a tied rule', async () => {
                await db.provisioning.VoipRewriteRule.update(ruleB, {priority: 10})
                const response = await postMove(`rules/${ruleC}`, 'up')
                expect(response.status).toEqual(200)
                expect(response.body.priority).toEqual(19)
                expect(await priorityOf(ruleA)).toEqual(20)
            })
            it('move a rule down past a tied rule', async () => {
                // ruleA ties with ruleC (20) and has the lower id, so it comes first
                await db.provisioning.VoipRewriteRule.update(ruleC, {priority: 20})
                const response = await postMove(`rules/${ruleA}`, 'down')
                expect(response.status).toEqual(200)
                expect(response.body.priority).toEqual(21)
                expect(await priorityOf(ruleC)).toEqual(20)
            })
        })

        describe('unique priorities', () => {
            let uniqSetId: number
            let autoSetId: number
            // in/callee rules ruleA (10), ruleB (20) of uniqSetId
            let ruleA: number
            let ruleB: number
            let ruleOut: number

            const body = (setId: number, priority?: number, extra: Partial<RulePost> = {}): Partial<RulePost> => ({
                set_id: setId,
                description: 'uniq rule',
                direction: RewriteRuleDirection.In,
                replace_pattern: 'foo',
                match_pattern: 'bar',
                field: RewriteRuleField.Callee,
                enabled: true,
                ...(priority === undefined ? {} : {priority}),
                ...extra,
            })

            const send = (method: 'post' | 'put' | 'patch', path: string, payload: unknown): request.Test =>
                request(app.getHttpServer())[method](`/api/rewrite-rules/sets/rules${path}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', method == 'patch' ? 'application/json-patch+json' : 'application/json')
                    .set('Prefer', 'return=representation')
                    .send(payload as object)

            const createRules = async (payload: Partial<RulePost>[]): Promise<number[]> => {
                const response = await send('post', '', payload)
                expect(response.status).toEqual(201)
                const ids = (response.body.data as {id: number}[]).map(rule => +rule.id)
                createdRuleIds.push(...ids)
                return ids
            }

            const priorityOf = async (id: number): Promise<number> =>
                (await db.provisioning.VoipRewriteRule.findOneByOrFail({id})).priority

            const errorsOf = (response: request.Response): [string, string][] =>
                (response.body.errors as ErrorEntry[]).map(e => [e.pointer, e.code])

            const createSet = async (name: string): Promise<number> => {
                const response = await request(app.getHttpServer())
                    .post('/api/rewrite-rules/sets')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .set('Prefer', 'return=representation')
                    .send({name: `${name}${suffix}`, reseller_id: 1, description: `${name} description`})
                expect(response.status).toEqual(201)
                createdSetIds.push(+response.body.data[0].id)
                return +response.body.data[0].id
            }

            it('create fixtures', async () => {
                uniqSetId = await createSet('test_uniq_set')
                autoSetId = await createSet('test_uniq_auto_set')
                const ids = await createRules([body(uniqSetId, 10), body(uniqSetId, 20)])
                ruleA = ids[0]
                ruleB = ids[1]
            })
            it('fail to create a rule with a used priority', async () => {
                const response = await send('post', '', body(uniqSetId, 10))
                expect(response.status).toEqual(422)
                expect(errorsOf(response)).toEqual([['/priority', 'REWRITE_RULE_PRIORITY_ALREADY_EXISTS']])
            })
            it('fail to create rules with a used priority or equal priorities in a bulk', async () => {
                const response = await send('post', '', [body(uniqSetId, 30), body(uniqSetId, 30), body(uniqSetId, 20)])
                expect(response.status).toEqual(422)
                expect(errorsOf(response)).toEqual([
                    ['/0/priority', 'REWRITE_RULE_PRIORITY_ALREADY_EXISTS'],
                    ['/1/priority', 'REWRITE_RULE_PRIORITY_ALREADY_EXISTS'],
                    ['/2/priority', 'REWRITE_RULE_PRIORITY_ALREADY_EXISTS'],
                ])
                expect((await db.provisioning.VoipRewriteRule.countBy({set_id: uniqSetId}))).toEqual(2)
            })
            it('create rules with the used priority in another direction, field or set', async () => {
                const ids = await createRules([
                    body(uniqSetId, 10, {direction: RewriteRuleDirection.Out}),
                    body(uniqSetId, 10, {field: RewriteRuleField.Caller}),
                    body(autoSetId, 10),
                ])
                expect(ids).toHaveLength(3)
                ruleOut = ids[0]
            })
            it('create rules without priority with ascending priorities after the highest of the set and the request', async () => {
                const ids = await createRules([body(autoSetId), body(autoSetId), body(uniqSetId), body(autoSetId, 50), body(autoSetId)])
                expect(await Promise.all(ids.map(priorityOf))).toEqual([51, 52, 21, 50, 53])
            })
            it('fail to update a rule to a used priority with PUT', async () => {
                const response = await send('put', `/${ruleB}`, body(uniqSetId, 10))
                expect(response.status).toEqual(422)
                expect(errorsOf(response)).toEqual([['/priority', 'REWRITE_RULE_PRIORITY_ALREADY_EXISTS']])
                expect(await priorityOf(ruleB)).toEqual(20)
            })
            it('fail to update a rule to a used priority with PATCH', async () => {
                const response = await send('patch', `/${ruleB}`, [{op: 'replace', path: '/priority', value: 10}])
                expect(response.status).toEqual(422)
                expect(errorsOf(response)).toEqual([['/priority', 'REWRITE_RULE_PRIORITY_ALREADY_EXISTS']])
            })
            it('fail to change the direction of a rule into a used priority, keep an unchanged rule editable', async () => {
                let response = await send('patch', `/${ruleOut}`, [{op: 'replace', path: '/direction', value: 'in'}])
                expect(response.status).toEqual(422)
                expect(errorsOf(response)).toEqual([['/priority', 'REWRITE_RULE_PRIORITY_ALREADY_EXISTS']])
                response = await send('put', `/${ruleOut}`, body(uniqSetId, 10, {direction: RewriteRuleDirection.Out, field: RewriteRuleField.Callee}))
                expect(response.status).toEqual(200)
            })
            it('fail to update rules to equal or used priorities in a bulk', async () => {
                let response = await send('put', '', {[ruleA]: body(uniqSetId, 15), [ruleB]: body(uniqSetId, 15)})
                expect(response.status).toEqual(422)
                expect(errorsOf(response)).toEqual([
                    [`/${ruleA}/priority`, 'REWRITE_RULE_PRIORITY_ALREADY_EXISTS'],
                    [`/${ruleB}/priority`, 'REWRITE_RULE_PRIORITY_ALREADY_EXISTS'],
                ])
                response = await send('patch', '', {[ruleB]: [{op: 'replace', path: '/priority', value: 10}]})
                expect(response.status).toEqual(422)
                expect(errorsOf(response)).toEqual([[`/${ruleB}/priority`, 'REWRITE_RULE_PRIORITY_ALREADY_EXISTS']])
            })
            it('swap the priorities of two rules in a bulk PUT', async () => {
                const response = await send('put', '', {[ruleA]: body(uniqSetId, 20), [ruleB]: body(uniqSetId, 10)})
                expect(response.status).toEqual(200)
                expect(await priorityOf(ruleA)).toEqual(20)
                expect(await priorityOf(ruleB)).toEqual(10)
            })
            it('update a rule keeping its priority', async () => {
                const response = await send('put', `/${ruleA}`, body(uniqSetId, 20, {description: 'kept'}))
                expect(response.status).toEqual(200)
            })
            it('edit a rule of an existing duplicate without changing its priority', async () => {
                await db.provisioning.VoipRewriteRule.update(ruleA, {priority: 10})
                const response = await send('patch', `/${ruleA}`, [{op: 'replace', path: '/description', value: 'legacy'}])
                expect(response.status).toEqual(200)
                expect(await priorityOf(ruleA)).toEqual(10)
                expect(await priorityOf(ruleB)).toEqual(10)
            })
        })

        describe('POST clone', () => {
            let cloneSetId: number
            let secondSetId: number
            // in/caller rules ruleA (10), ruleB (20) of cloneSetId
            let ruleA: number
            let ruleB: number
            let firstCloneId: number

            const createSet = async (name: string): Promise<number> => {
                const response = await request(app.getHttpServer())
                    .post('/api/rewrite-rules/sets')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .set('Prefer', 'return=representation')
                    .send({name: `${name}${suffix}`, reseller_id: 1, description: `${name} description`})
                expect(response.status).toEqual(201)
                createdSetIds.push(+response.body.data[0].id)
                return +response.body.data[0].id
            }
            const createRule = async (priority: number): Promise<number> => {
                const rule: RulePost = {
                    set_id: cloneSetId,
                    description: `clone rule ${priority}`,
                    priority,
                    direction: RewriteRuleDirection.In,
                    replace_pattern: '\\2',
                    match_pattern: '^(${caller_cc})?([1-9][0-9]+)$',
                    field: RewriteRuleField.Caller,
                    enabled: true,
                }
                const response = await request(app.getHttpServer())
                    .post('/api/rewrite-rules/sets/rules')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .set('Prefer', 'return=representation')
                    .send(rule)
                expect(response.status).toEqual(201)
                createdRuleIds.push(+response.body.data[0].id)
                return +response.body.data[0].id
            }
            const postClone = (path: string, payload: object): request.Test =>
                request(app.getHttpServer())
                    .post(`/api/rewrite-rules/sets/${path}/clone`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .set('Prefer', 'return=representation')
                    .send(payload)
            const errorsOf = (response: request.Response): [string, string][] =>
                (response.body.errors as ErrorEntry[]).map(e => [e.pointer, e.code])

            it('create fixtures', async () => {
                cloneSetId = await createSet('test_clone_set')
                secondSetId = await createSet('test_clone_second_set')
                ruleA = await createRule(10)
                ruleB = await createRule(20)
            })
            it('clone a rule to the end of its set', async () => {
                const response = await postClone(`rules/${ruleA}`, {})
                expect(response.status).toEqual(201)
                const rule: RewriteRuleResponseDto = response.body.data[0]
                firstCloneId = +rule.id
                createdRuleIds.push(firstCloneId)
                expect(firstCloneId).not.toEqual(ruleA)
                expect(rule).toMatchObject({
                    set_id: cloneSetId,
                    description: 'clone rule 10',
                    direction: RewriteRuleDirection.In,
                    field: RewriteRuleField.Caller,
                    replace_pattern: '\\2',
                    enabled: true,
                    priority: 21,
                })
                expect(response.headers.location).toEqual(`/api/rewrite-rules/sets/rules/${firstCloneId}`)
            })
            it('keep the match pattern with its variable', async () => {
                const rule = await db.provisioning.VoipRewriteRule.findOneByOrFail({id: firstCloneId})
                const source = await db.provisioning.VoipRewriteRule.findOneByOrFail({id: ruleA})
                expect(rule.match_pattern).toEqual(source.match_pattern)
            })
            it('clone a rule through the path of its set', async () => {
                const response = await postClone(`${cloneSetId}/rules/${ruleB}`, {})
                expect(response.status).toEqual(201)
                createdRuleIds.push(+response.body.data[0].id)
                expect(response.body.data[0].priority).toEqual(22)
                expect(response.headers.location).toEqual(`/api/rewrite-rules/sets/${cloneSetId}/rules/${response.body.data[0].id}`)
            })
            it('fail to clone a rule through the path of another set', async () => {
                const response = await postClone(`${secondSetId}/rules/${ruleA}`, {})
                expect(response.status).toEqual(404)
            })
            it('use the given priority', async () => {
                const response = await postClone(`rules/${ruleA}`, {priority: 30})
                expect(response.status).toEqual(201)
                createdRuleIds.push(+response.body.data[0].id)
                expect(response.body.data[0].priority).toEqual(30)
            })
            it('fail with a priority that the set, direction and field already use', async () => {
                const response = await postClone(`rules/${ruleA}`, {priority: 10})
                expect(response.status).toEqual(422)
                expect(errorsOf(response)).toEqual([['/priority', 'REWRITE_RULE_PRIORITY_ALREADY_EXISTS']])
            })
            it('clone into another set after its highest priority', async () => {
                const first = await postClone(`rules/${ruleA}`, {set_id: secondSetId})
                expect(first.status).toEqual(201)
                createdRuleIds.push(+first.body.data[0].id)
                expect(first.body.data[0]).toMatchObject({set_id: secondSetId, priority: 1})
                const second = await postClone(`rules/${ruleA}`, {set_id: secondSetId})
                expect(second.status).toEqual(201)
                createdRuleIds.push(+second.body.data[0].id)
                expect(second.body.data[0].priority).toEqual(2)
            })
            it('fail to clear a required field', async () => {
                const response = await postClone(`rules/${ruleA}`, {description: null})
                expect(response.status).toEqual(422)
                expect(new Set(errorsOf(response).map(([pointer]) => pointer))).toEqual(new Set(['/description']))
            })
            it('use the enabled flag of the body', async () => {
                const response = await postClone(`rules/${ruleA}`, {enabled: false})
                expect(response.status).toEqual(201)
                createdRuleIds.push(+response.body.data[0].id)
                expect(response.body.data[0].enabled).toBe(false)
            })
            it('journal the clone as a create of the rule', async () => {
                const journal = await db.billing.Journal.findOneByOrFail({resource_name: 'rewrite-rules/sets/rules', resource_id: firstCloneId, timestamp: MoreThanOrEqual(startedAt)})
                expect(journal.operation).toEqual('create')
            })
            it('fail with an unknown field', async () => {
                const response = await postClone(`rules/${ruleA}`, {unknownField: 'test'})
                expect(response.status).toEqual(422)
            })
            it('fail for an unknown rule', async () => {
                const response = await postClone('rules/999911111122', {})
                expect(response.status).toEqual(404)
            })
        })
    })

    describe('Rule DELETE', () => {
        it('delete created rules', async () => {
            for (const id of createdRuleIds) {
                const result = await request(app.getHttpServer())
                    .delete(`/api/rewrite-rules/sets/rules/${id}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                expect(result.status).toEqual(204)
            }
        })
        it('delete created sets', async () => {
            for (const id of createdSetIds) {
                const result = await request(app.getHttpServer())
                    .delete(`/api/rewrite-rules/sets/${id}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                expect(result.status).toEqual(204)
            }
        })
        it('delete created journals', async () => {
            await db.billing.Journal.delete({username: creds.username, timestamp: MoreThanOrEqual(startedAt)})
        })

        it('delete mock admin', async () => {
            await db.billing.Admin.delete({login: creds.username})
        })
    })
})
