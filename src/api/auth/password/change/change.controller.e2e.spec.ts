import {INestApplication} from '@nestjs/common'
import {Test} from '@nestjs/testing'
import request from 'supertest'
import {MoreThanOrEqual} from 'typeorm'

import {AuthPasswordChangeModule} from './change.module'

import {AppModule} from '~/app.module'
import {AppService} from '~/app.service'
import {setupApp} from '~/app.setup'
import {AuthService} from '~/auth/auth.service'
import {RbacRole} from '~/config/constants.config'
import {db, internal} from '~/entities'

describe('', () => {
    let app: INestApplication
    let appService: AppService
    let authService: AuthService
    let fixtureAdminId: number
    let readOnlyAdminId: number
    const startedAt = Date.now() / 1000
    const creds = {username: `mockAdminUser${process.env.JEST_WORKER_ID}`, password: 'mockAdminPass'}
    const fixture = {
        username: `pwchange${process.env.JEST_WORKER_ID}x${Date.now()}`,
        password: 'OldPass#Abc123$Xyz!q',
        newPassword: 'NewPass#Def456$Uvw!r',
    }
    const readOnlyFixture = {
        username: `pwchangero${process.env.JEST_WORKER_ID}x${Date.now()}`,
        password: 'RoOldPass#Ghi789$Rst!s',
        newPassword: 'RoNewPass#Jkl012$Opq!t',
    }
    const basicAuth = (username: string, password: string): [string, string] =>
        ['Authorization', 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64')]

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [AuthPasswordChangeModule, AppModule],
        })
            .compile()

        appService = moduleRef.get<AppService>(AppService)
        authService = moduleRef.get<AuthService>(AuthService)

        app = moduleRef.createNestApplication()

        app.setGlobalPrefix('api')
        setupApp(app)

        await app.init()

        const adminRole = await db.billing.AclRole.findOneByOrFail({role: RbacRole.admin})
        const adminFlags = {
            reseller_id: 1,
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
        }

        await db.billing.Admin.delete({login: creds.username})
        await db.billing.Admin.insert({
            ...adminFlags,
            login: creds.username,
            saltedpass: 'mockAdminSaltedpass',
        })

        const fixtureInternal = new internal.Admin()
        fixtureInternal.password = fixture.password
        const result = await db.billing.Admin.insert({
            ...adminFlags,
            login: fixture.username,
            saltedpass: await fixtureInternal.generateSaltedpass(),
        })
        fixtureAdminId = result.identifiers[0].id

        const readOnlyInternal = new internal.Admin()
        readOnlyInternal.password = readOnlyFixture.password
        const expiredAt = new Date()
        expiredAt.setDate(expiredAt.getDate() - AppService.config.security.password.web_max_age_days - 2)
        const readOnlyResult = await db.billing.Admin.insert({
            ...adminFlags,
            login: readOnlyFixture.username,
            saltedpass: await readOnlyInternal.generateSaltedpass(),
            saltedpass_modify_timestamp: expiredAt,
            read_only: true,
        })
        readOnlyAdminId = readOnlyResult.identifiers[0].id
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
        const realCompare: (pass: string, saltedpass: string) => Promise<boolean> =
            authService.compareBcryptPassword.bind(authService)
        jest.spyOn(authService, 'compareBcryptPassword').mockImplementation(
            async (pass: string, saltedpass: string) => saltedpass === 'mockAdminSaltedpass' || realCompare(pass, saltedpass),
        )
        expect(await authService.compareBcryptPassword('123', 'mockAdminSaltedpass')).toBe(true)
    })

    it('obtain auth token', async () => {
        const response = await request(app.getHttpServer())
            .post('/api/auth/jwt')
            .set('Accept', 'application/json')
            .set('Content-Type', 'application/json')
            .send(creds)
        expect(response.status).toEqual(201)
        expect(response.body['access_token']).toBeDefined()
    })

    describe('', () => { // main tests block
        describe('POST', () => {
            it('log in with the fixture admin password', async () => {
                const response = await request(app.getHttpServer())
                    .get('/api/auth/userinfo')
                    .set(...basicAuth(fixture.username, fixture.password))
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(200)
            })

            it('change the password', async () => {
                const before = await db.billing.Admin.findOneByOrFail({id: fixtureAdminId})
                const response = await request(app.getHttpServer())
                    .post('/api/auth/password/change')
                    .set(...basicAuth(fixture.username, fixture.password))
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send({new_password: fixture.newPassword})
                expect(response.status).toEqual(201)

                const after = await db.billing.Admin.findOneByOrFail({id: fixtureAdminId})
                expect(after.saltedpass).not.toEqual(before.saltedpass)
                expect(after.saltedpass_modify_timestamp.getTime())
                    .toBeGreaterThanOrEqual(before.saltedpass_modify_timestamp.getTime())
                expect(await authService.compareBcryptPassword(fixture.password, after.saltedpass)).toBe(false)
                expect(await authService.compareBcryptPassword(fixture.newPassword, after.saltedpass)).toBe(true)
                expect(await db.billing.AdminPasswordJournal.countBy({admin_id: fixtureAdminId})).toEqual(1)
            })

            it('log in with the new password', async () => {
                const response = await request(app.getHttpServer())
                    .get('/api/auth/userinfo')
                    .set(...basicAuth(fixture.username, fixture.newPassword))
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(200)
                expect(response.body.username).toEqual(fixture.username)
            })

            it('reject a weak password with 422', async () => {
                const response = await request(app.getHttpServer())
                    .post('/api/auth/password/change')
                    .set(...basicAuth(fixture.username, fixture.newPassword))
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send({new_password: 'weak'})
                expect(response.status).toEqual(422)
            })

            it('reject other routes for a read-only admin with an expired password', async () => {
                const response = await request(app.getHttpServer())
                    .get('/api/auth/userinfo')
                    .set(...basicAuth(readOnlyFixture.username, readOnlyFixture.password))
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(403)
                expect(response.body.errorCode).toEqual('PASSWORD_EXPIRED')
            })

            it('change the expired password of a read-only admin', async () => {
                const response = await request(app.getHttpServer())
                    .post('/api/auth/password/change')
                    .set(...basicAuth(readOnlyFixture.username, readOnlyFixture.password))
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send({new_password: readOnlyFixture.newPassword})
                expect(response.status).toEqual(201)
            })

            it('log in as the read-only admin with the new password', async () => {
                const response = await request(app.getHttpServer())
                    .get('/api/auth/userinfo')
                    .set(...basicAuth(readOnlyFixture.username, readOnlyFixture.newPassword))
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(200)
                expect(response.body.username).toEqual(readOnlyFixture.username)
            })
        })
    })

    describe('Auth Password Change DELETE', () => {
        it('delete created journals', async () => {
            await db.billing.Journal.delete({username: fixture.username, timestamp: MoreThanOrEqual(startedAt)})
            await db.billing.Journal.delete({username: readOnlyFixture.username, timestamp: MoreThanOrEqual(startedAt)})
            await db.billing.Journal.delete({username: creds.username, timestamp: MoreThanOrEqual(startedAt)})
        })

        it('delete fixture admins', async () => {
            for (const id of [fixtureAdminId, readOnlyAdminId]) {
                if (id) {
                    await db.billing.AdminPasswordJournal.delete({admin_id: id})
                    await db.billing.Admin.delete(id)
                }
            }
        })

        it('delete mock admin', async () => {
            await db.billing.Admin.delete({login: creds.username})
        })
    })
})
