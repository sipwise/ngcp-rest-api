import {HttpStatus, INestApplication} from '@nestjs/common'
import {Test} from '@nestjs/testing'
import request from 'supertest'
import {In} from 'typeorm'

import {AdminModule} from './admin.module'

import {AppModule} from '~/app.module'
import {AppService} from '~/app.service'
import {setupApp} from '~/app.setup'
import {AuthService} from '~/auth/auth.service'
import {RbacRole} from '~/config/constants.config'
import {db} from '~/entities'
import {ErrorEntry} from '~/helpers/errors.helper'
import {passwordJournalHash} from '~/helpers/password.helper'
import {Operation as PatchOperation} from '~/helpers/patch.helper'

type AdminPost = {
    email: string
    reseller_id?: number
    login: string
    is_master: boolean
    is_active: boolean
    read_only: boolean
    show_passwords: boolean
    call_data: boolean
    billing_data: boolean
    can_reset_password: boolean
    password: string
    role: RbacRole
    enable_2fa: boolean
    otp_init?: boolean
    otp_secret_key?: string
}

describe('AdminController', () => {
    let app: INestApplication
    let appService: AppService
    let authService: AuthService
    let authHeader: [string, string]
    let systemAuthHeader: [string, string]
    let createdAdminIds: number[] = []
    const strongPassword = 'FFFooobarbaz123!!!' //  MT#60560
    const creds = {username: `mockAdminUser${process.env.JEST_WORKER_ID}`, password: 'mockAdminPass'}
    const systemCreds = {username: `mockSystemUser${process.env.JEST_WORKER_ID}`, password: 'mockSystemPass'}
    const run = Date.now().toString(36)
    const loginOf = (name: string): string => `${name}_${run}`

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [AdminModule, AppModule],
        })
            .compile()

        appService = moduleRef.get<AppService>(AppService)
        authService = moduleRef.get<AuthService>(AuthService)

        createdAdminIds = []

        app = moduleRef.createNestApplication()

        app.setGlobalPrefix('api')
        setupApp(app)

        await app.init()

        // creating and deleting system and lintercept admins needs the system role
        const mockAdmins = [
            {login: creds.username, role: RbacRole.admin, is_superuser: true, is_system: false},
            {login: systemCreds.username, role: RbacRole.system, is_superuser: false, is_system: true},
        ]
        for (const mockAdmin of mockAdmins) {
            await db.billing.Admin.delete({login: mockAdmin.login})
            const role = await db.billing.AclRole.findOneByOrFail({role: mockAdmin.role})
            await db.billing.Admin.insert({
                reseller_id: 1,
                login: mockAdmin.login,
                saltedpass: 'mockAdminSaltedpass',
                saltedpass_modify_timestamp: new Date(),
                role_id: role.id,
                is_master: true,
                is_superuser: mockAdmin.is_superuser,
                is_system: mockAdmin.is_system,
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
        }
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

    it('should load db entities', async () => {
        const admin = db.billing.Admin.create()
        admin.is_active = true
        admin.email = `staticadmin_${run}@example.com`
        admin.role_id = 1
        admin.is_master = true
        admin.login = loginOf('staticadmin')
        admin.saltedpass = strongPassword

        const result = await db.billing.Admin.insert(admin)
        expect(result.identifiers.length).toBeGreaterThan(0)
        createdAdminIds.push(result.identifiers[0].id)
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

    it('obtain system auth token', async () => {
        const response = await request(app.getHttpServer())
            .post('/api/auth/jwt')
            .set('Accept', 'application/json')
            .set('Content-Type', 'application/json')
            .send(systemCreds)
        expect(response.status).toEqual(201)
        expect(response.body['access_token']).toBeDefined()
        systemAuthHeader = ['Authorization', 'Bearer ' + response.body['access_token']]
    })

    describe('', () => { // main tests block
        describe('Create initial admins', () => {
            const admins: AdminPost[] = [
                {
                    billing_data: true,
                    call_data: false,
                    can_reset_password: true,
                    is_active: true,
                    is_master: true,
                    email: `adminmaster_${run}@example.com`,
                    login: loginOf('adminmaster'),
                    password: strongPassword,
                    read_only: false,
                    reseller_id: 1,
                    role: RbacRole.admin,
                    show_passwords: true,
                    enable_2fa:false,
                },
                {
                    billing_data: true,
                    call_data: false,
                    can_reset_password: true,
                    is_active: true,
                    is_master: false,
                    email: `admin_${run}@example.com`,
                    login: loginOf('admin'),
                    password: strongPassword,
                    read_only: false,
                    reseller_id: 1,
                    role: RbacRole.admin,
                    show_passwords: true,
                    enable_2fa:false,
                },
                {
                    billing_data: true,
                    call_data: false,
                    can_reset_password: true,
                    is_active: true,
                    is_master: true,
                    email: `system_${run}@example.com`,
                    login: loginOf('system'),
                    password: strongPassword,
                    read_only: false,
                    reseller_id: 1,
                    role: RbacRole.system,
                    show_passwords: true,
                    enable_2fa:false,
                },
                {
                    billing_data: true,
                    call_data: false,
                    can_reset_password: true,
                    is_active: true,
                    is_master: true,
                    email: `resellermaster_${run}@example.com`,
                    login: loginOf('resellermaster'),
                    password: strongPassword,
                    read_only: false,
                    reseller_id: 1,
                    role: RbacRole.reseller,
                    show_passwords: true,
                    enable_2fa:false,
                },
                {
                    billing_data: true,
                    call_data: false,
                    can_reset_password: true,
                    is_active: true,
                    is_master: false,
                    email: `reseller_${run}@example.com`,
                    login: loginOf('reseller'),
                    password: strongPassword,
                    read_only: false,
                    reseller_id: 1,
                    role: RbacRole.reseller,
                    show_passwords: true,
                    enable_2fa:false,
                },
                {
                    billing_data: true,
                    call_data: false,
                    can_reset_password: true,
                    is_active: true,
                    is_master: true,
                    email: `ccareadmin_${run}@example.com`,
                    login: loginOf('ccareadmin'),
                    password: strongPassword,
                    read_only: false,
                    reseller_id: 1,
                    role: RbacRole.ccareadmin,
                    show_passwords: true,
                    enable_2fa:false,
                },
                {
                    billing_data: true,
                    call_data: false,
                    can_reset_password: true,
                    is_active: true,
                    is_master: true,
                    email: `ccare_${run}@example.com`,
                    login: loginOf('ccare'),
                    password: strongPassword,
                    read_only: false,
                    reseller_id: 1,
                    role: RbacRole.ccare,
                    show_passwords: true,
                    enable_2fa:false,
                },
                {
                    billing_data: true,
                    call_data: false,
                    can_reset_password: true,
                    is_active: true,
                    is_master: true,
                    email: `lintercept_${run}@example.com`,
                    login: loginOf('lintercept'),
                    password: strongPassword,
                    read_only: false,
                    reseller_id: 1,
                    role: RbacRole.lintercept,
                    show_passwords: true,
                    enable_2fa:false,
                },
                {
                    billing_data: true,
                    call_data: false,
                    can_reset_password: true,
                    is_active: true,
                    is_master: true,
                    email: `2faProvidedSecret_${run}@example.com`,
                    login: loginOf('2faProvidedSecret'),
                    password: strongPassword,
                    read_only: false,
                    reseller_id: 1,
                    role: RbacRole.admin,
                    show_passwords: true,
                    enable_2fa:true,
                    otp_secret_key: '3SLSWZPQQBB7WBRYDAQZ5J77W5D7I6GU',
                },
                {
                    billing_data: true,
                    call_data: false,
                    can_reset_password: true,
                    is_active: true,
                    is_master: true,
                    email: `2faGeneratedSecret_${run}@example.com`,
                    login: loginOf('2faGeneratedSecret'),
                    password: strongPassword,
                    read_only: false,
                    reseller_id: 1,
                    role: RbacRole.admin,
                    show_passwords: true,
                    enable_2fa:true,
                },
            ]
            const single = admins.pop()
            it('should create single admin ' + single.login, async () => {
                expect.assertions(1)
                const response = await request(app.getHttpServer())
                    .post('/api/admins')
                    .set(...systemAuthHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .set('Prefer', 'return=representation')
                    .send(single)
                expect(response.status).toEqual(201)
                createdAdminIds.push(+response.body.data[0].id)
            })
            it('should create admins bulk', async () => {
                expect.assertions(1)
                const response = await request(app.getHttpServer())
                    .post('/api/admins')
                    .set(...systemAuthHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .set('Prefer', 'return=representation')
                    .send(admins)
                expect(response.status).toEqual(201)
                for (const admin of response.body.data) {
                    createdAdminIds.push(+admin.id)
                }
            })
        })

        describe('Admins GET', () => {
            const tt = [
                {
                    username: loginOf('system'),
                    password: strongPassword, want: 200, canSeeResellerId: true,
                },
                {
                    username: loginOf('adminmaster'),
                    password: strongPassword, want: 200, canSeeResellerId: true,
                },
                {
                    username: loginOf('admin'),
                    password: strongPassword, want: 200, canSeeResellerId: true,
                },
                {
                    username: loginOf('resellermaster'),
                    password: strongPassword, want: 200, canSeeResellerId: false,
                },
                {
                    username: loginOf('reseller'),
                    password: strongPassword, want: 200, canSeeResellerId: false,
                },
                {
                    username: loginOf('ccareadmin'),
                    password: strongPassword, want: 200, canSeeResellerId: true,
                },
                {
                    username: loginOf('ccare'),
                    password: strongPassword, want: 200, canSeeResellerId: false,
                },
                {
                    username: loginOf('lintercept'),
                    password: strongPassword, want: 403, canSeeResellerId: false,
                },
            ]
            for (const test of tt) {
                it('finds all admins as role: ' + test.username, async () => {
                    const response = await request(app.getHttpServer())
                        .get('/api/admins')
                        .auth(test.username, test.password)
                        .set('Accept', 'application/json')
                    expect(response.status).toEqual(test.want)
                    if (response.body.data !== undefined) {
                        if (test.canSeeResellerId)
                            expect(response.body.data[0].reseller_id).toBeDefined()
                        else {
                            expect(response.body.data[0].reseller_id).not.toBeDefined()
                        }
                    }
                })
            }
            it('keeps tz in the page links and renders in it', async () => {
                const response = await request(app.getHttpServer())
                    .get('/api/admins?rows=1&page=2&tz=UTC')
                    .auth(loginOf('system'), strongPassword)
                    .set('Accept', 'application/hal+json')
                expect(response.status).toEqual(200)
                expect(response.body._links.self.href).toEqual('/api/admins?rows=1&page=2&tz=UTC')
                expect(response.body._links.prev.href).toEqual('/api/admins?page=1&rows=1&tz=UTC')
                expect(response.body._links.next.href).toEqual('/api/admins?page=3&rows=1&tz=UTC')
                const [admin] = response.body._embedded['ngcp:admins']
                expect(response.body._links['ngcp:admins']).toEqual([{href: `/api/admins/${admin.id}`}])
                expect(admin.password_last_modify_time).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
            })

            it('renders tz=owner in the default timezone (no owner support)', async () => {
                const read = (query: string): request.Test => request(app.getHttpServer())
                    .get(`/api/admins?login=${loginOf('system')}${query}`)
                    .auth(loginOf('system'), strongPassword)
                    .set('Accept', 'application/json')
                const [owner, plain] = [await read('&tz=owner'), await read('')]
                expect([owner.status, plain.status]).toEqual([200, 200])
                expect(owner.body.data[0].password_last_modify_time).toMatch(/\.\d{3}(Z|[+-]\d{2}:\d{2})$/)
                expect(owner.body.data).toEqual(plain.body.data)
            })

            it('rejects use_owner_tz as an unknown parameter', async () => {
                const response = await request(app.getHttpServer())
                    .get('/api/admins?use_owner_tz=1')
                    .auth(loginOf('system'), strongPassword)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(400)
                expect(response.body.errors).toEqual([expect.objectContaining({parameter: 'use_owner_tz'})])
            })

            it('filters boolean fields by true/false and 1/0', async () => {
                const logins = `${loginOf('adminmaster')},${loginOf('admin')}`
                const tt = [
                    ['true', [loginOf('adminmaster')]],
                    ['false', [loginOf('admin')]],
                    ['1', [loginOf('adminmaster')]],
                    ['0', [loginOf('admin')]],
                    ['true,false', [loginOf('admin'), loginOf('adminmaster')]],
                ] as const
                for (const [value, want] of tt) {
                    const response = await request(app.getHttpServer())
                        .get(`/api/admins?login=${logins}&is_master=${value}`)
                        .auth(loginOf('system'), strongPassword)
                        .set('Accept', 'application/json')
                    expect(response.status).toEqual(200)
                    expect(response.body.data.map((a: {login: string}) => a.login).sort()).toEqual([...want].sort())
                }
            })

            it('rejects boolean filter values other than true/false', async () => {
                for (const value of ['yes', 'tru*', '']) {
                    const response = await request(app.getHttpServer())
                        .get(`/api/admins?is_master=${value}`)
                        .auth(loginOf('system'), strongPassword)
                        .set('Accept', 'application/json')
                    expect(response.status).toEqual(400)
                    expect(response.body.errors).toEqual([{
                        parameter: 'is_master', code: 'INVALID_BOOLEAN', message: 'is_master must be true or false',
                    }])
                }
            })

            it('hides otp_secret from other users', async () => {
                const response = await request(app.getHttpServer())
                    .get(`/api/admins?login=${loginOf('2faGeneratedSecret')}`)
                    .auth(loginOf('adminmaster'), strongPassword)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(200)
                expect(response.body.data[0].otp_secret_key).toBeUndefined()

                const res = await db.billing.Admin.findOne({where: {login: loginOf('2faGeneratedSecret')}})
                expect(res.otp_secret).toBeDefined()
            })
            it('generates otp_secret if enable_2fa is set but otp_secret_key is not set', async () => {
                const res = await db.billing.Admin.findOne({where: {login: loginOf('2faGeneratedSecret')}})
                expect(res.otp_secret).toBeDefined()
            })
            it('uses otp_secret if enable_2fa is set and otp_secret_key is set', async () => {
                const res = await db.billing.Admin.findOne({where: {login: loginOf('2faProvidedSecret')}})
                expect(res.otp_secret).toBe('3SLSWZPQQBB7WBRYDAQZ5J77W5D7I6GU')
            })
            it('makes otp_secret null and otp_ini to false if enable_2fa is not set', async () => {
                const response = await request(app.getHttpServer())
                    .get(`/api/admins?login=${loginOf('adminmaster')}`)
                    .auth(loginOf('adminmaster'), strongPassword)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(200)
                expect(response.body.data[0].otp_secret_key).toBeNull()
                expect(response.body.data[0].enable_2fa).toBe(false)
            })
        })

        describe('Admins POST', () => {
            const tt = [
                {
                    username: loginOf('system'),
                    password: strongPassword, roles: [
                        {role: RbacRole.system, isMaster: false, want: 201},
                        {role: RbacRole.admin, isMaster: true, want: 201},
                        {role: RbacRole.admin, isMaster: false, want: 201},
                        {role: RbacRole.reseller, isMaster: true, want: 201},
                        {role: RbacRole.reseller, isMaster: false, want: 201},
                        {role: RbacRole.ccareadmin, isMaster: false, want: 201},
                        {role: RbacRole.ccare, isMaster: false, want: 201},
                        {role: RbacRole.lintercept, isMaster: false, want: 201},
                    ], canSeeResellerId: true,
                },
                {
                    username: loginOf('adminmaster'),
                    password: strongPassword, roles: [
                        {role: RbacRole.system, isMaster: false, want: 403},
                        {role: RbacRole.admin, isMaster: true, want: 201},
                        {role: RbacRole.admin, isMaster: false, want: 201},
                        {role: RbacRole.reseller, isMaster: true, want: 201},
                        {role: RbacRole.reseller, isMaster: false, want: 201},
                        {role: RbacRole.ccareadmin, isMaster: false, want: 201},
                        {role: RbacRole.ccare, isMaster: false, want: 201},
                        {role: RbacRole.lintercept, isMaster: false, want: 403},
                    ], canSeeResellerId: true,
                },
                {
                    username: loginOf('admin'),
                    password: strongPassword, roles: [
                        {role: RbacRole.system, isMaster: false, want: 403},
                        {role: RbacRole.admin, isMaster: true, want: 403},
                        {role: RbacRole.admin, isMaster: false, want: 403},
                        {role: RbacRole.reseller, isMaster: true, want: 403},
                        {role: RbacRole.reseller, isMaster: false, want: 403},
                        {role: RbacRole.ccareadmin, isMaster: false, want: 403},
                        {role: RbacRole.ccare, isMaster: false, want: 403},
                        {role: RbacRole.lintercept, isMaster: false, want: 403},
                    ], canSeeResellerId: true,
                },
                {
                    username: loginOf('resellermaster'),
                    password: strongPassword, roles: [
                        {role: RbacRole.system, isMaster: false, want: 403},
                        {role: RbacRole.admin, isMaster: true, want: 403},
                        {role: RbacRole.admin, isMaster: false, want: 403},
                        {role: RbacRole.reseller, isMaster: true, want: 201},
                        {role: RbacRole.reseller, isMaster: false, want: 201},
                        {role: RbacRole.ccareadmin, isMaster: false, want: 201},
                        {role: RbacRole.ccare, isMaster: false, want: 201},
                        {role: RbacRole.lintercept, isMaster: false, want: 403},
                    ], canSeeResellerId: false,
                },
                {
                    username: loginOf('reseller'),
                    password: strongPassword, roles: [
                        {role: RbacRole.system, isMaster: false, want: 403},
                        {role: RbacRole.admin, isMaster: true, want: 403},
                        {role: RbacRole.admin, isMaster: false, want: 403},
                        {role: RbacRole.reseller, isMaster: true, want: 403},
                        {role: RbacRole.reseller, isMaster: false, want: 403},
                        {role: RbacRole.ccareadmin, isMaster: false, want: 403},
                        {role: RbacRole.ccare, isMaster: false, want: 403},
                        {role: RbacRole.lintercept, isMaster: false, want: 403},
                    ], canSeeResellerId: false,
                },
                {
                    username: loginOf('ccareadmin'),
                    password: strongPassword, roles: [
                        {role: RbacRole.system, isMaster: false, want: 403},
                        {role: RbacRole.admin, isMaster: true, want: 403},
                        {role: RbacRole.admin, isMaster: false, want: 403},
                        {role: RbacRole.reseller, isMaster: true, want: 403},
                        {role: RbacRole.reseller, isMaster: false, want: 403},
                        {role: RbacRole.ccareadmin, isMaster: false, want: 403},
                        {role: RbacRole.ccare, isMaster: false, want: 403},
                        {role: RbacRole.lintercept, isMaster: false, want: 403},
                    ], canSeeResellerId: true,
                },
                {
                    username: loginOf('ccare'),
                    password: strongPassword, roles: [
                        {role: RbacRole.system, isMaster: false, want: 403},
                        {role: RbacRole.admin, isMaster: true, want: 403},
                        {role: RbacRole.admin, isMaster: false, want: 403},
                        {role: RbacRole.reseller, isMaster: true, want: 403},
                        {role: RbacRole.reseller, isMaster: false, want: 403},
                        {role: RbacRole.ccareadmin, isMaster: false, want: 403},
                        {role: RbacRole.ccare, isMaster: false, want: 403},
                        {role: RbacRole.lintercept, isMaster: false, want: 403},
                    ], canSeeResellerId: false,
                },
                {
                    username: loginOf('lintercept'),
                    password: strongPassword, roles: [
                        {role: RbacRole.system, isMaster: false, want: 403},
                        {role: RbacRole.admin, isMaster: true, want: 403},
                        {role: RbacRole.admin, isMaster: false, want: 403},
                        {role: RbacRole.reseller, isMaster: true, want: 403},
                        {role: RbacRole.reseller, isMaster: false, want: 403},
                        {role: RbacRole.ccareadmin, isMaster: false, want: 403},
                        {role: RbacRole.ccare, isMaster: false, want: 403},
                        {role: RbacRole.lintercept, isMaster: false, want: 403},
                    ], canSeeResellerId: false,
                },
            ]
            for (const test of tt) {
                for (const roleTest of test.roles) {
                    const message = roleTest.want == 201 ? 'succeed' : 'fail'
                    it(`${test.username}: should ${message} creating {role: ${roleTest.role}, isMaster: ${roleTest.isMaster}}`, async () => {
                        const rand = getRandomInt(10000, 99999)
                        const data: AdminPost = {
                            billing_data: true,
                            call_data: false,
                            can_reset_password: true,
                            is_active: true,
                            is_master: roleTest.isMaster,
                            email: `${test.username}_create_${rand}@example.com`,
                            login: `create_${rand}_${run}`,
                            password: `${strongPassword}_create${rand}`,
                            read_only: false,
                            ...(test.canSeeResellerId ? {reseller_id: 1} : {}),
                            role: roleTest.role,
                            show_passwords: true,
                            enable_2fa: false,
                        }
                        const response = await request(app.getHttpServer())
                            .post('/api/admins')
                            .auth(test.username, test.password)
                            .set('Accept', 'application/json')
                            .set('Content-Type', 'application/json')
                            .set('Prefer', 'return=representation')
                            .send(data)
                        expect(response.status).toEqual(roleTest.want)
                        if (response.status == 201) {
                            if (test.canSeeResellerId)
                                expect(response.body.data[0].reseller_id).toBeDefined()
                            else {
                                expect(response.body.data[0].reseller_id).not.toBeDefined()
                            }
                            createdAdminIds.push(+response.body.data[0].id)
                        }
                    })
                }
            }
            it('should fail if required fields are missing', async () => {
                const data = {
                    billing_data: true,
                    call_data: false,
                    can_reset_password: true,
                    is_active: true,
                    is_master: true,
                    read_only: false,
                    reseller_id: 1,
                    role: RbacRole.admin,
                    show_passwords: true,
                }
                const want = HttpStatus.UNPROCESSABLE_ENTITY
                const response = await request(app.getHttpServer())
                    .post('/api/admins')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .set('Prefer', 'return=representation')
                    .send(data)
                expect(response.status).toEqual(want)
            })
            it('should fail if invalid fields are provided', async () => {
                const data = {
                    billing_data: true,
                    call_data: false,
                    can_reset_password: true,
                    is_active: true,
                    is_master: true,
                    read_only: false,
                    reseller_id: 1,
                    role: RbacRole.admin,
                    show_passwords: true,
                    enable_2fa: false,
                }
                data['nonWhitelistedField'] = 'invalid'
                const want = HttpStatus.UNPROCESSABLE_ENTITY
                const response = await request(app.getHttpServer())
                    .post('/api/admins')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .set('Prefer', 'return=representation')
                    .send(data)
                expect(response.status).toEqual(want)
            })
        })

        describe('Admins reseller_id', () => {
            let adminCreatedId: number
            let resellerCreatedId: number
            const newAdmin = (login: string, role: RbacRole, password = strongPassword): Omit<AdminPost, 'reseller_id'> => ({
                billing_data: true,
                call_data: false,
                can_reset_password: true,
                is_active: true,
                is_master: false,
                email: `${login}@example.com`,
                login: login,
                password: password,
                read_only: false,
                role: role,
                show_passwords: true,
                enable_2fa: false,
            })
            it('admin: should fail creating admin without reseller_id', async () => {
                const response = await request(app.getHttpServer())
                    .post('/api/admins')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send(newAdmin('rid_admin_none', RbacRole.admin))
                expect(response.status).toEqual(422)
                expect(JSON.stringify(response.body.errors)).toContain('reseller_id should not be empty')
            })
            it('admin: should create admin with reseller_id', async () => {
                const response = await request(app.getHttpServer())
                    .post('/api/admins')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .set('Prefer', 'return=representation')
                    .send({...newAdmin(loginOf('rid_admin'), RbacRole.admin), reseller_id: 1})
                expect(response.status).toEqual(201)
                adminCreatedId = +response.body.data[0].id
                createdAdminIds.push(adminCreatedId)
            })
            it('admin: should fail updating admin without reseller_id', async () => {
                const response = await request(app.getHttpServer())
                    .put(`/api/admins/${adminCreatedId}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send(newAdmin(loginOf('rid_admin'), RbacRole.admin))
                expect(response.status).toEqual(422)
                expect(JSON.stringify(response.body.errors)).toContain('reseller_id should not be empty')
            })
            it('admin: should fail emptying reseller_id with patch', async () => {
                const tt: PatchOperation[][] = [
                    [{op: 'replace', path: '/reseller_id', value: null}],
                    [{op: 'remove', path: '/reseller_id'}],
                ]
                for (const emptyPatch of tt) {
                    const response = await request(app.getHttpServer())
                        .patch(`/api/admins/${adminCreatedId}`)
                        .set(...authHeader)
                        .set('Accept', 'application/json')
                        .set('Content-Type', 'application/json-patch+json')
                        .send(emptyPatch)
                    expect(response.status).toEqual(422)
                    expect(JSON.stringify(response.body.errors)).toContain('reseller_id should not be empty')
                }
            })
            it('admin: should update admin with reseller_id', async () => {
                const response = await request(app.getHttpServer())
                    .put(`/api/admins/${adminCreatedId}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .set('Prefer', 'return=representation')
                    .send({...newAdmin(loginOf('rid_admin'), RbacRole.admin, `${strongPassword}_put`), reseller_id: 1})
                expect(response.status).toEqual(200)
                expect(response.body.reseller_id).toEqual(1)
            })
            it('resellermaster: should fail creating admin with reseller_id', async () => {
                const response = await request(app.getHttpServer())
                    .post('/api/admins')
                    .auth(loginOf('resellermaster'), strongPassword)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send({...newAdmin(loginOf('rid_reseller'), RbacRole.reseller), reseller_id: 1})
                expect(response.status).toEqual(422)
                expect(JSON.stringify(response.body.errors)).toContain('property reseller_id should not exist')
            })
            it('resellermaster: should create admin without reseller_id', async () => {
                const response = await request(app.getHttpServer())
                    .post('/api/admins')
                    .auth(loginOf('resellermaster'), strongPassword)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .set('Prefer', 'return=representation')
                    .send(newAdmin(loginOf('rid_reseller'), RbacRole.reseller))
                expect(response.status).toEqual(201)
                resellerCreatedId = +response.body.data[0].id
                createdAdminIds.push(resellerCreatedId)
            })
            it('resellermaster: should fail updating admin with reseller_id', async () => {
                const response = await request(app.getHttpServer())
                    .put(`/api/admins/${resellerCreatedId}`)
                    .auth(loginOf('resellermaster'), strongPassword)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send({...newAdmin(loginOf('rid_reseller'), RbacRole.reseller), reseller_id: 1})
                expect(response.status).toEqual(422)
                expect(JSON.stringify(response.body.errors)).toContain('property reseller_id should not exist')
            })
            it('resellermaster: should fail patching reseller_id', async () => {
                const response = await request(app.getHttpServer())
                    .patch(`/api/admins/${resellerCreatedId}`)
                    .auth(loginOf('resellermaster'), strongPassword)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json-patch+json')
                    .send([{op: 'replace', path: '/reseller_id', value: 1}])
                expect(response.status).toEqual(422)
                expect(JSON.stringify(response.body.errors)).toContain('property reseller_id should not exist')
            })
            it('resellermaster: should patch admin without reseller_id', async () => {
                const response = await request(app.getHttpServer())
                    .patch(`/api/admins/${resellerCreatedId}`)
                    .auth(loginOf('resellermaster'), strongPassword)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json-patch+json')
                    .set('Prefer', 'return=representation')
                    .send([{op: 'replace', path: '/email', value: `rid_reseller_patched_${run}@example.com`}])
                expect(response.status).toEqual(200)
                expect(response.body.email).toEqual(`rid_reseller_patched_${run}@example.com`)
            })
            it('admin: should read the reseller_id of the user on admin created by resellermaster', async () => {
                const response = await request(app.getHttpServer())
                    .get(`/api/admins/${resellerCreatedId}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(200)
                expect(response.body.reseller_id).toEqual(1)
            })
        })

        describe('Admins PATCH', () => {
            let createdId: number
            it('should create admin', async () => {
                const data: AdminPost = {
                    billing_data: true,
                    call_data: false,
                    can_reset_password: true,
                    is_active: true,
                    is_master: true,
                    email: `update_self_${run}@example.com`,
                    login: loginOf('update_self'),
                    password: strongPassword,
                    read_only: false,
                    reseller_id: 1,
                    role: RbacRole.admin,
                    show_passwords: true,
                    enable_2fa: false,
                }
                const response = await request(app.getHttpServer())
                    .post('/api/admins')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .set('Prefer', 'return=representation')
                    .send(data)
                expect(response.status).toEqual(201)
                createdId = response.body.data[0].id
                createdAdminIds.push(createdId)
            })
            const protectedFields = {
                'login': 'trying_to_update', 'role': RbacRole.system, 'is_master': false, 'is_active': false,
                'read_only': true, 'show_passwords': false,
                'call_data': true, 'billing_data': false,
            }
            for (const key in protectedFields) {
                it(`should fail updating {key: ${key}} on self`, async () => {
                    const patch: PatchOperation[] = [
                        {op: 'replace', path: `/${key}`, value: protectedFields[key]},
                    ]
                    const patchResponse = await request(app.getHttpServer())
                        .patch(`/api/admins/${createdId}`)
                        .auth(loginOf('update_self'), strongPassword)
                        .set('Accept', 'application/json')
                        .set('Content-Type', 'application/json-patch+json')
                        .send(patch)
                    expect(patchResponse.status).toEqual(403)
                })
            }
            it('should fail password validation', async () => {
                const patch: PatchOperation[] = [
                    {op: 'replace', path: '/password', value: 'weakpassword'},
                ]
                const patchResponse = await request(app.getHttpServer())
                    .patch(`/api/admins/${createdId}`)
                    .auth(loginOf('update_self'), strongPassword)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json-patch+json')
                    .send(patch)
                expect(patchResponse.status).toEqual(422)
                expect(patchResponse.body.errorCode).toEqual('VALIDATION_FAILED')
                expect(patchResponse.body.errors.length).toBeGreaterThan(0)
                expect(patchResponse.body.errors.every((e: ErrorEntry) => e.pointer == '/password')).toBe(true)
                expect(JSON.stringify(patchResponse.body)).not.toContain('weakpassword')
            })
            it('should not echo the password in a POST validation error', async () => {
                const password = 'weakpassword_not_echoed'
                const response = await request(app.getHttpServer())
                    .post('/api/admins')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send([{
                        login: `pw_echo_${Date.now().toString(36)}`,
                        password: password,
                        reseller_id: 1,
                        role: RbacRole.admin,
                    }])
                expect(response.status).toEqual(422)
                expect(response.body.errors.length).toBeGreaterThan(0)
                expect(response.body.errors.some((e: ErrorEntry) => e.pointer == '/0/password')).toBe(true)
                expect(JSON.stringify(response.body)).not.toContain(password)
            })
            it('should turn on 2fa', async () => {
                const patch: PatchOperation[] = [
                    {op: 'replace', path: '/enable_2fa', value: true},
                ]
                const patchResponse = await request(app.getHttpServer())
                    .patch(`/api/admins/${createdId}`)
                    .auth(loginOf('update_self'), strongPassword)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json-patch+json')
                    .set('Prefer', 'return=representation')
                    .send(patch)
                expect(patchResponse.status).toEqual(200)
                expect(patchResponse.body.enable_2fa).toEqual(true)
                expect(patchResponse.body.otp_secret_key).not.toBeNull()
                expect(patchResponse.body.otp_secret_key).toBeDefined()
                expect(patchResponse.body.otp_init).toBe(true)
            })
        })

        describe('Admins role deprecated flags', () => {
            const flags: [RbacRole, boolean, boolean, boolean, boolean][] = [
                [RbacRole.system, true, false, false, false],
                [RbacRole.admin, false, true, false, false],
                [RbacRole.reseller, false, false, false, false],
                [RbacRole.ccareadmin, false, true, true, false],
                [RbacRole.lintercept, false, false, false, true],
                [RbacRole.ccare, false, false, true, false],
            ]
            const adminOf = (name: string, role: RbacRole): AdminPost => ({
                billing_data: true,
                call_data: false,
                can_reset_password: true,
                is_active: true,
                is_master: false,
                email: `${name}@example.com`,
                login: loginOf(name),
                password: strongPassword,
                read_only: false,
                reseller_id: 1,
                role: role,
                show_passwords: true,
                enable_2fa: false,
            })
            const expectFlags = async (
                id: number,
                isSystem: boolean,
                isSuperuser: boolean,
                isCcare: boolean,
                lawfulIntercept: boolean,
            ): Promise<void> => {
                const row = await db.billing.Admin.findOneByOrFail({id})
                expect({
                    is_system: row.is_system,
                    is_superuser: row.is_superuser,
                    is_ccare: row.is_ccare,
                    lawful_intercept: row.lawful_intercept,
                }).toEqual({
                    is_system: isSystem,
                    is_superuser: isSuperuser,
                    is_ccare: isCcare,
                    lawful_intercept: lawfulIntercept,
                })
            }
            let flagsId: number

            for (const [role, isSystem, isSuperuser, isCcare, lawfulIntercept] of flags) {
                it(`sets the flags of role ${role} on POST`, async () => {
                    const response = await request(app.getHttpServer())
                        .post('/api/admins')
                        .set(...systemAuthHeader)
                        .set('Content-Type', 'application/json')
                        .send(adminOf(`flags_${role}`, role))
                    expect(response.status).toEqual(201)
                    const {id} = await db.billing.Admin.findOneByOrFail({login: loginOf(`flags_${role}`)})
                    createdAdminIds.push(id)
                    await expectFlags(id, isSystem, isSuperuser, isCcare, lawfulIntercept)
                    flagsId = id
                })
            }

            it('recalculates the flags on PUT role change', async () => {
                const response = await request(app.getHttpServer())
                    .put(`/api/admins/${flagsId}`)
                    .set(...systemAuthHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send({...adminOf('flags_ccare', RbacRole.admin), password: `${strongPassword}_flags`})
                expect(response.status).toEqual(204)
                await expectFlags(flagsId, false, true, false, false)
            })

            it('recalculates the flags on PATCH role change', async () => {
                const patch: PatchOperation[] = [{op: 'replace', path: '/role', value: RbacRole.ccareadmin}]
                const response = await request(app.getHttpServer())
                    .patch(`/api/admins/${flagsId}`)
                    .set(...systemAuthHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json-patch+json')
                    .send(patch)
                expect(response.status).toEqual(204)
                await expectFlags(flagsId, false, true, true, false)
            })

            it('sets lawful_intercept only on PATCH role change to lintercept', async () => {
                const patch: PatchOperation[] = [{op: 'replace', path: '/role', value: RbacRole.lintercept}]
                const response = await request(app.getHttpServer())
                    .patch(`/api/admins/${flagsId}`)
                    .set(...systemAuthHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json-patch+json')
                    .send(patch)
                expect(response.status).toEqual(204)
                await expectFlags(flagsId, false, false, false, true)
            })

            it('does not return the flags', async () => {
                const item = await request(app.getHttpServer())
                    .get(`/api/admins/${flagsId}`)
                    .set(...systemAuthHeader)
                    .set('Accept', 'application/json')
                expect(item.status).toEqual(200)
                const list = await request(app.getHttpServer())
                    .get('/api/admins')
                    .set(...systemAuthHeader)
                    .set('Accept', 'application/json')
                expect(list.status).toEqual(200)
                for (const admin of [item.body, ...list.body.data]) {
                    for (const key of ['is_system', 'is_superuser', 'is_ccare', 'lawful_intercept'])
                        expect(admin).not.toHaveProperty(key)
                }
            })

            for (const key of ['is_system', 'is_superuser', 'is_ccare', 'lawful_intercept']) {
                it(`rejects ${key} in the POST body`, async () => {
                    const response = await request(app.getHttpServer())
                        .post('/api/admins')
                        .set(...systemAuthHeader)
                        .set('Content-Type', 'application/json')
                        .send({...adminOf(`flags_body_${key}`, RbacRole.reseller), [key]: true})
                    expect(response.status).toEqual(422)
                })

                it(`rejects ${key} as a query parameter`, async () => {
                    const response = await request(app.getHttpServer())
                        .get(`/api/admins?${key}=1`)
                        .set(...systemAuthHeader)
                    expect(response.status).toEqual(400)
                })
            }
        })

        describe('Admins bulk passwords', () => {
            const ids: number[] = []
            const adminBody = (name: string, password: string): object => ({
                billing_data: true,
                call_data: false,
                can_reset_password: true,
                is_active: true,
                is_master: false,
                email: `${name}_${run}@example.com`,
                login: loginOf(name),
                password,
                read_only: false,
                reseller_id: 1,
                role: RbacRole.admin,
                show_passwords: true,
                enable_2fa: false,
            })
            const journalIds = async (id: number): Promise<number[]> =>
                (await db.billing.AdminPasswordJournal.find({where: {admin_id: id}, order: {id: 'ASC'}})).map(journal => journal.id)
            const send = (method: 'put' | 'delete', body: object): request.Test => request(app.getHttpServer())[method]('/api/admins')
                .set(...systemAuthHeader)
                .set('Accept', 'application/json')
                .set('Content-Type', 'application/json')
                .send(body)

            it('writes one password journal entry per created admin', async () => {
                const response = await request(app.getHttpServer())
                    .post('/api/admins')
                    .set(...systemAuthHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .set('Prefer', 'return=representation')
                    .send([adminBody('pw_a', strongPassword), adminBody('pw_b', strongPassword), adminBody('pw_c', strongPassword)])
                expect(response.status).toEqual(201)
                ids.push(...response.body.data.map((admin: {id: number}) => +admin.id))
                createdAdminIds.push(...ids)
                for (const id of ids)
                    expect(await journalIds(id)).toHaveLength(1)
            })

            it('adds a journal entry per updated admin and drops the oldest beyond the limit', async () => {
                const keep = appService.config.security.password.web_keep_last_used
                const old = []
                for (let n = 1; n < keep; n++)
                    old.push({admin_id: ids[2], value: await passwordJournalHash(`old_${n}`)})
                await db.billing.AdminPasswordJournal.insert(old)
                const [oldest] = await journalIds(ids[2])
                const response = await send('put', {
                    [ids[0]]: adminBody('pw_a', 'GGGooobarbaz123!!!'),
                    [ids[2]]: adminBody('pw_c', 'GGGooobarbaz123!!!'),
                })
                expect(response.status).toEqual(204)
                expect(await journalIds(ids[0])).toHaveLength(2)
                expect(await journalIds(ids[1])).toHaveLength(1)
                const trimmed = await journalIds(ids[2])
                expect(trimmed).toHaveLength(keep)
                expect(trimmed).not.toContain(oldest)
            })

            it('rejects a reused password with the pointer of its item and keeps the journals', async () => {
                const response = await send('put', {
                    [ids[0]]: adminBody('pw_a', 'HHHooobarbaz123!!!'),
                    [ids[1]]: adminBody('pw_b', strongPassword),
                })
                expect(response.status).toEqual(422)
                expect(response.body.errors).toEqual([
                    {pointer: `/${ids[1]}/password`, code: 'PASSWORD_ALREADY_USED', message: expect.any(String)},
                ])
                expect(await journalIds(ids[0])).toHaveLength(2)
                expect(await journalIds(ids[1])).toHaveLength(1)
            })

            it('points at the unknown ids of a bulk DELETE by their index', async () => {
                const response = await send('delete', [ids[0], 999999998, ids[1], 999999999])
                expect(response.status).toEqual(422)
                expect(response.body.errors.map((error: ErrorEntry) => [error.pointer, error.code])).toEqual([
                    ['/1', 'ENTRY_NOT_FOUND'],
                    ['/3', 'ENTRY_NOT_FOUND'],
                ])
            })

            it('points at the own id of a bulk DELETE by its index', async () => {
                const {id: ownId} = await db.billing.Admin.findOneByOrFail({login: systemCreds.username})
                const response = await send('delete', [ids[0], ownId])
                expect(response.status).toEqual(403)
                expect(response.body.errors.map((error: ErrorEntry) => [error.pointer, error.code])).toEqual([
                    ['/1', 'ADMIN_DELETE_SELF'],
                ])
            })
        })

        describe('Admins lintercept', () => {
            const postAdmin = async (auth: [string, string], name: string, role: string, isMaster = false): Promise<request.Response> =>
                request(app.getHttpServer())
                    .post('/api/admins')
                    .auth(...auth)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send({
                        billing_data: true,
                        call_data: false,
                        can_reset_password: true,
                        is_active: true,
                        is_master: isMaster,
                        email: `${name}@example.com`,
                        login: loginOf(name),
                        password: strongPassword,
                        read_only: false,
                        reseller_id: 1,
                        role: role,
                        show_passwords: true,
                        enable_2fa: false,
                    })
            const created = async (name: string): Promise<void> => {
                const {id} = await db.billing.Admin.findOneByOrFail({login: loginOf(name)})
                createdAdminIds.push(id)
            }

            it('lets a system master create a lintercept admin', async () => {
                const response = await postAdmin([loginOf('system'), strongPassword], 'li_by_master', RbacRole.lintercept)
                expect(response.status).toEqual(201)
                await created('li_by_master')
            })

            it('rejects creating a lintercept admin by a non-master system admin', async () => {
                const response = await postAdmin([loginOf('system'), strongPassword], 'li_system_nm', RbacRole.system)
                expect(response.status).toEqual(201)
                await created('li_system_nm')
                const rejected = await postAdmin([loginOf('li_system_nm'), strongPassword], 'li_by_nm', RbacRole.lintercept)
                expect(rejected.status).toEqual(403)
                expect(await db.billing.Admin.findOneBy({login: loginOf('li_by_nm')})).toBeNull()
            })

            for (const role of [RbacRole.subscriber, RbacRole.subscriberadmin]) {
                it(`rejects role ${role}`, async () => {
                    const response = await postAdmin([loginOf('system'), strongPassword], `role_${role}`, role)
                    expect(response.status).toEqual(422)
                })
            }
        })

        describe('Admins read-only', () => {
            const readOnlyAuth: [string, string] = [loginOf('readonly'), strongPassword]
            const adminBody = (name: string, readOnly = false): AdminPost => ({
                billing_data: true,
                call_data: true,
                can_reset_password: true,
                is_active: true,
                is_master: true,
                email: `${name}_${run}@example.com`,
                login: loginOf(name),
                password: strongPassword,
                read_only: readOnly,
                reseller_id: 1,
                role: RbacRole.admin,
                show_passwords: true,
                enable_2fa: false,
            })
            let targetId: number

            it('creates a read-only admin', async () => {
                const response = await request(app.getHttpServer())
                    .post('/api/admins')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send([adminBody('readonly', true), adminBody('readonly_target')])
                expect(response.status).toEqual(204)
                const created = await db.billing.Admin.findBy({login: In([loginOf('readonly'), loginOf('readonly_target')])})
                createdAdminIds.push(...created.map(admin => admin.id))
                targetId = created.find(admin => admin.login === loginOf('readonly_target')).id
            })

            it('allows GET', async () => {
                const list = await request(app.getHttpServer())
                    .get('/api/admins')
                    .auth(...readOnlyAuth)
                    .set('Accept', 'application/json')
                expect(list.status).toEqual(200)
                const item = await request(app.getHttpServer())
                    .get(`/api/admins/${targetId}`)
                    .auth(...readOnlyAuth)
                    .set('Accept', 'application/json')
                expect(item.status).toEqual(200)
            })

            it('allows HEAD', async () => {
                const response = await request(app.getHttpServer())
                    .head(`/api/admins/${targetId}`)
                    .auth(...readOnlyAuth)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(200)
            })

            it('rejects POST with 403', async () => {
                const response = await request(app.getHttpServer())
                    .post('/api/admins')
                    .auth(...readOnlyAuth)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send(adminBody('readonly_post'))
                expect(response.status).toEqual(403)
                expect(await db.billing.Admin.findOneBy({login: loginOf('readonly_post')})).toBeNull()
            })

            it('rejects PUT with 403', async () => {
                const response = await request(app.getHttpServer())
                    .put(`/api/admins/${targetId}`)
                    .auth(...readOnlyAuth)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send({...adminBody('readonly_target'), email: `readonly_put_${run}@example.com`})
                expect(response.status).toEqual(403)
                const {email} = await db.billing.Admin.findOneByOrFail({id: targetId})
                expect(email).toEqual(`readonly_target_${run}@example.com`)
            })

            it('rejects PATCH with 403', async () => {
                const patch: PatchOperation[] = [{op: 'replace', path: '/email', value: `readonly_patch_${run}@example.com`}]
                const response = await request(app.getHttpServer())
                    .patch(`/api/admins/${targetId}`)
                    .auth(...readOnlyAuth)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json-patch+json')
                    .send(patch)
                expect(response.status).toEqual(403)
                const {email} = await db.billing.Admin.findOneByOrFail({id: targetId})
                expect(email).toEqual(`readonly_target_${run}@example.com`)
            })

            it('rejects DELETE with 403', async () => {
                const response = await request(app.getHttpServer())
                    .delete(`/api/admins/${targetId}`)
                    .auth(...readOnlyAuth)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(403)
                expect(await db.billing.Admin.findOneBy({id: targetId})).not.toBeNull()
            })
        })
    })

    describe('Admins DELETE', () => {
        it('delete single admin', async () => {
            const single = createdAdminIds[createdAdminIds.length - 1]
            if (single != undefined) {
                const result = await request(app.getHttpServer())
                    .delete(`/api/admins/${single}`)
                    .set(...systemAuthHeader)
                    .set('Accept', 'application/json')
                expect(result.status).toEqual(204)
            }
        })
        it('delete created admins bulk', async () => {
            const result = await request(app.getHttpServer())
                .delete('/api/admins')
                .set(...systemAuthHeader)
                .set('Accept', 'application/json')
                .set('Content-Type', 'application/json')
                .send(createdAdminIds.slice(0, -1))
            expect(result.status).toEqual(204)
        })
        it('fail if double array', async () => {
            const result = await request(app.getHttpServer())
                .delete('/api/admins')
                .set(...authHeader)
                .set('Accept', 'application/json')
                .set('Content-Type', 'application/json')
                .send([1.2, 3.4])
            expect(result.status).toEqual(422)
            expect(result.body.errors).toEqual([{pointer: '/0', code: 'isInt', message: 'id must be an integer number'}])
        })
        it('fail if not array', async () => {
            const result = await request(app.getHttpServer())
                .delete('/api/admins')
                .set(...authHeader)
                .set('Accept', 'application/json')
                .set('Content-Type', 'application/json')
                .send({id: 1})
            expect(result.status).toEqual(422)
            expect(result.body.errors).toEqual([{pointer: '', code: 'isArray', message: 'id must be an array'}])
        })
        it('fails if no body and no params are defined', async () => {
            const result = await request(app.getHttpServer())
                .delete('/api/admins')
                .set(...authHeader)
                .set('Accept', 'application/json')
            expect(result.status).toEqual(400)
        })
        it('delete created journals', async () => {
            if (createdAdminIds.length)
                await db.billing.Journal.delete({resource_name: 'admins', resource_id: In(createdAdminIds)})
        })

        it('delete mock admins', async () => {
            await db.billing.Admin.delete({login: In([creds.username, systemCreds.username])})
        })
    })
})

function getRandomInt(min: number, max: number): number {
    min = Math.ceil(min)
    max = Math.floor(max)
    return Math.floor(Math.random() * (max - min) + min) // The maximum is exclusive and the minimum is inclusive
}
