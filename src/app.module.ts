import * as path from 'path'

import {
    DynamicModule,
    ForwardReference,
    Global,
    Logger,
    MiddlewareConsumer,
    Module,
    NestModule,
    OnModuleInit,
    RequestMethod,
    Type,
} from '@nestjs/common'
import {ConfigModule} from '@nestjs/config'
import {DiscoveryModule, HttpAdapterHost} from '@nestjs/core'
import {ScheduleModule} from '@nestjs/schedule'
import {AcceptLanguageResolver, CookieResolver, HeaderResolver, I18nModule, QueryResolver} from 'nestjs-i18n'

import {AdminModule} from './api/admins/admin.module'
import {AuthGrafanaModule} from './api/auth/grafana/grafana.module'
import {AuthJwtModule} from './api/auth/jwt/jwt.module'
import {AuthOtpModule} from './api/auth/otp/otp.module'
import {AuthPasswordChangeModule} from './api/auth/password/change/change.module'
import {AuthPasswordModule} from './api/auth/password/password.module'
import {AuthTokenModule} from './api/auth/tokens/token.module'
import {AuthUserinfoModule} from './api/auth/userinfo/userinfo.module'
import {BanAdminModule} from './api/bans/admins/admin.module'
import {BanModule} from './api/bans/ban.module'
import {BanIpModule} from './api/bans/ips/ip.module'
import {BanRegistrationModule} from './api/bans/registrations/registration.module'
import {BanSubscriberModule} from './api/bans/subscribers/subscriber.module'
import {ClearCallCounterModule} from './api/clearcallcounters/clear-call-counter.module'
import {ContactModule} from './api/contacts/contact.module'
import {ContractModule} from './api/contracts/contract.module'
import {CustomerContactModule} from './api/customercontacts/customer-contact.module'
import {CustomerBalanceModule} from './api/customers/balances/balance.module'
import {CustomerModule} from './api/customers/customer.module'
import {CustomerPhonebookModule} from './api/customers/phonebook/phonebook.module'
import {CustomerPreferenceModule} from './api/customers/preferences/preference.module'
import {CustomerSpeedDialModule} from './api/customerspeeddials/customer-speed-dial.module'
import {DomainModule} from './api/domains/domain.module'
import {DomainPreferenceModule} from './api/domains/preferences/preference.module'
import {FileshareModule} from './api/fileshare/fileshare.module'
import {HeaderManipulationModule} from './api/header-manipulations/header-manipulation.module'
import {HeaderManipulationRuleActionModule} from './api/header-manipulations/sets/rules/actions/action.module'
import {HeaderManipulationRuleConditionModule} from './api/header-manipulations/sets/rules/conditions/condition.module'
import {HeaderManipulationRuleModule} from './api/header-manipulations/sets/rules/rule.module'
import {HeaderManipulationSetModule} from './api/header-manipulations/sets/set.module'
import {InvoiceModule} from './api/invoices/invoice.module'
import {JournalModule} from './api/journals/journal.module'
import {NCOSLevelModule} from './api/ncos/levels/level.module'
import {NCOSModule} from './api/ncos/ncos.module'
import {NCOSPatternModule} from './api/ncos/patterns/pattern.module'
import {NCOSSetLevelModule} from './api/ncos/sets/levels/level.module'
import {NCOSSetModule} from './api/ncos/sets/set.module'
import {NumberModule} from './api/numbers/number.module'
import {PbxGroupModule} from './api/pbx/groups/group.module'
import {PbxGroupMemberModule} from './api/pbx/groups/members/member.module'
import {PbxModule} from './api/pbx/pbx.module'
import {PbxUserModule} from './api/pbx/users/user.module'
import {PeeringGroupModule} from './api/peerings/groups/group.module'
import {PeeringInboundRuleModule} from './api/peerings/groups/inbound-rules/inbound-rule.module'
import {PeeringRuleModule} from './api/peerings/groups/rules/rule.module'
import {PeeringServerPreferenceModule} from './api/peerings/groups/servers/preferences/preference.module'
import {PeeringGroupServerModule} from './api/peerings/groups/servers/server.module'
import {PeeringInboundRuleOverviewModule} from './api/peerings/overview/inbound-rules/inbound-rule.module'
import {PeeringOverviewModule} from './api/peerings/overview/overview.module'
import {PeeringRuleOverviewModule} from './api/peerings/overview/rules/rule.module'
import {PeeringModule} from './api/peerings/peering.module'
import {PreferenceMetaModule} from './api/preferences-meta/preference-meta.module'
import {ProductModule} from './api/products/product.module'
import {ResellerPhonebookModule} from './api/resellers/phonebook/phonebook.module'
import {ResellerPreferenceModule} from './api/resellers/preferences/preference.module'
import {ResellerModule} from './api/resellers/reseller.module'
import {RewriteRuleModule as RewriteModule} from './api/rewrite-rules/rewrite-rule.module'
import {RewriteRuleModule} from './api/rewrite-rules/sets/rules/rule.module'
import {RewriteRuleSetModule} from './api/rewrite-rules/sets/set.module'
import {StatisticsModule} from './api/statistics/statistics.module'
import {SubscriberEffectivePreferenceModule} from './api/subscribers/effective-preferences/effective-preference.module'
import {SubscriberPhonebookModule} from './api/subscribers/phonebook/phonebook.module'
import {SubscriberPreferenceModule} from './api/subscribers/preferences/preference.module'
import {SubscriberModule} from './api/subscribers/subscriber.module'
import {SystemContactModule} from './api/systemcontacts/system-contact.module'
import {InvoiceTemplateModule} from './api/templates/invoices/invoice.module'
import {TemplateModule} from './api/templates/template.module'
import {TimeSetEventModule} from './api/time-sets/events/event.module'
import {TimeSetModule} from './api/time-sets/time-set.module'
import {TimezoneModule} from './api/timezones/timezone.module'
import {VoicemailModule} from './api/voicemails/voicemail.module'
import {AppService} from './app.service'
import {AuthModule} from './auth/auth.module'
import {AppConfig} from './config/schemas/app.config.schema'
import {DatabaseModule} from './database/database.module'
import {RedisModule} from './database/redis.module'
import {keepBodyParserErrors} from './helpers/http-exception.filter'
import {I18nErrorCodeLoader} from './helpers/i18n-loader.helper'
import {TaskAgentModule} from './helpers/task-agent.module'
import {ExpandInterceptor} from './interceptors/expand.interceptor'
import {InterceptorModule} from './interceptors/interceptor.module'
import {LazyFieldInterceptor} from './interceptors/lazy-field.interceptor'
import {LicenseModule} from './license/license.module'
import {LicenseService} from './license/license.service'
import {ContentTypeMiddleware} from './middleware/content-type.middleware'
import {ContextMiddleware} from './middleware/context.middleware'
import {LoggerMiddleware} from './middleware/logger.middleware'
import {ReadLimitMiddleware} from './middleware/read-limit.middleware'
import {StateMiddleware} from './middleware/state.middleware'
import {TimezoneMiddleware} from './middleware/timezone.middleware'
import {DbStateSchedule} from './schedules/dbstate.schedule'
import {FileshareSchedule} from './schedules/fileshare.schedule'
import {RedisStateSchedule} from './schedules/redisstate.schedule'

let modulesImport: Array<Type<unknown> | DynamicModule | Promise<DynamicModule> | ForwardReference> = [
    ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        load: [
            function (): AppConfig {
                return AppService.config
            },
        ],
    }),
    I18nModule.forRoot({
        fallbackLanguage: 'en',
        loader: I18nErrorCodeLoader,
        loaderOptions: {
            path: path.join(__dirname, '/localisation/'),
            // reload on change while developing; the watcher would keep test workers alive
            watch: process.env.NODE_ENV == 'development',
        },
        resolvers: [
            {use: QueryResolver, options: ['lang', 'locale', 'l']},
            new HeaderResolver(['x-custom-lang']),
            AcceptLanguageResolver,
            new CookieResolver(['lang', 'locale', 'l']),
        ],
    }),
    AdminModule,
    AuthModule,
    AuthGrafanaModule,
    AuthJwtModule,
    AuthTokenModule,
    AuthUserinfoModule,
    BanAdminModule,
    BanRegistrationModule,
    BanIpModule,
    BanSubscriberModule,
    BanModule,
    ClearCallCounterModule,
    ContactModule,
    ContractModule,
    CustomerBalanceModule,
    CustomerPhonebookModule,
    CustomerPreferenceModule,
    CustomerModule,
    CustomerContactModule,
    CustomerSpeedDialModule,
    DatabaseModule,
    PreferenceMetaModule,
    DomainPreferenceModule,
    DomainModule,
    FileshareModule,
    NCOSLevelModule,
    NCOSPatternModule,
    NCOSModule,
    NCOSSetModule,
    NCOSSetLevelModule,
    HeaderManipulationModule,
    HeaderManipulationRuleConditionModule,
    HeaderManipulationRuleActionModule,
    HeaderManipulationRuleModule,
    HeaderManipulationSetModule,
    InvoiceModule,
    InvoiceTemplateModule,
    NumberModule,
    AuthOtpModule,
    PbxUserModule,
    PbxModule,
    PbxGroupMemberModule,
    PbxGroupModule,
    PeeringModule,
    PeeringServerPreferenceModule,
    PeeringGroupServerModule,
    PeeringInboundRuleModule,
    PeeringInboundRuleOverviewModule,
    PeeringRuleOverviewModule,
    PeeringOverviewModule,
    PeeringRuleModule,
    PeeringGroupModule,
    ProductModule,
    RedisModule,
    ResellerPhonebookModule,
    ResellerPreferenceModule,
    ResellerModule,
    RewriteModule,
    RewriteRuleModule,
    RewriteRuleSetModule,
    StatisticsModule,
    SubscriberPhonebookModule,
    SubscriberPreferenceModule,
    SubscriberEffectivePreferenceModule,
    SubscriberModule,
    SystemContactModule,
    TemplateModule,
    TimeSetEventModule,
    TimeSetModule,
    TimezoneModule,
    VoicemailModule,
    LicenseModule,
    AuthPasswordModule,
    AuthPasswordChangeModule,
    ScheduleModule.forRoot(),
    DiscoveryModule,
    TaskAgentModule,
]
if (process.env.NODE_ENV != 'test') {
    modulesImport = [
        ...modulesImport,
        InterceptorModule,
        JournalModule,
    ]
}

@Global()
@Module({
    imports: [
        ...modulesImport,
    ],
    exports: [
        AppService,
        Logger,
        LicenseService,
    ],
    providers: [
        AppService,
        DbStateSchedule,
        ExpandInterceptor,
        FileshareSchedule,
        LazyFieldInterceptor,
        RedisStateSchedule,
        Logger,
        LicenseService,
    ],
})
export class AppModule implements NestModule, OnModuleInit {
    constructor(private readonly adapterHost: HttpAdapterHost) {}

    onModuleInit(): void {
        keepBodyParserErrors(this.adapterHost.httpAdapter)
    }

    configure(consumer: MiddlewareConsumer): void {
        consumer.apply(ContentTypeMiddleware, ContextMiddleware, LoggerMiddleware, StateMiddleware, TimezoneMiddleware, ReadLimitMiddleware).forRoutes({
            path: '*',
            method: RequestMethod.ALL,
        })
    }
}
