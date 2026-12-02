// TODO: Anys here seem to be necessary due to the nature of the data being transformed.
// Wait for NestJS to provide a better way to handle this.
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-return */
import {CallHandler, ExecutionContext, HttpStatus, Injectable, NestInterceptor, Type} from '@nestjs/common'
import halson from 'halson'
import {Observable} from 'rxjs'
import {mergeMap} from 'rxjs/operators'

import {AppService} from '~/app.service'
import {responseModel} from '~/decorators/response-model.decorator'
import {singletonParentField, singletonUrl} from '~/decorators/singleton-resource.decorator'
import {CreateResponseDto} from '~/dto/create-response.dto'
import {lazyFieldRequest} from '~/helpers/lazy-field.helper'
import {collectionUrl} from '~/helpers/uri.helper'
import {forEachYield} from '~/helpers/yield.helper'

/**
 * Defines the names of query parameters for pagination
 */
interface TransformInterceptorOptions {
    pageName?: string;
    perPageName?: string;
}

/**
 * Rel name from the route path without the prefix, optional-group braces and parameters:
 * `/api/v2/header-manipulations/sets/{:setId/}rules{/:ruleId}/conditions` ->
 * `header-manipulations/sets/rules/conditions`
 */
export function halRelName(path: string): string {
    const subPath = path.replace(/^\/api\/(v2\/)?/, '').replace(/[{}]/g, '')
    return subPath
        .split('/')
        .filter(segment => segment !== '' && !segment.startsWith(':'))
        .join('/')
}

/**
 * TransformInterceptor transforms the data that is returned based on values set in the 'Accept' HTTP header.
 *
 * If the 'Accept' header explicitly contains 'application/json' that data is returned as is.
 * In all other cases the data is transformed into 'application/hal+json' before it is returned.
 */
@Injectable()
export class TransformInterceptor implements NestInterceptor {
    private readonly pageName: string
    private readonly perPageName: string

    /**
     * Creates a new TransformInterceptor with query parameter names set
     * @param options Query parameter names
     */
    constructor(options: TransformInterceptorOptions) {
        const {pageName = 'page', perPageName = 'rows'} = options
        this.pageName = pageName
        this.perPageName = perPageName
    }

    /**
     * Transforms data that is returned to 'application/hal+json' depending on 'Accept' headers
     *
     * If content type explicitly is set to 'application/json' normal JSON is returned. In all other cases
     * JSON+HAL is returned.
     *
     * header prefer determines whether content is sent back or not
     *
     * @param context ExecutionContext to access HTTP request
     * @param next  Next CallHandler
     *
     * @returns data JSON or HAL+JSON
     */
    intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
        const ctx = context.switchToHttp()
        return next.handle().pipe(mergeMap(async (data: any) => {
            const req = ctx.getRequest()
            const res = ctx.getResponse()
            const config = AppService.config

            if (res.passthrough) {
                return data
            }

            if (req.method == 'POST' && res.statusCode == HttpStatus.CREATED)
                this.addLocationHeader(req, res, data)

            /**
             * if prefer header is empty we return 204 no content on all methods except POST and GET
             * if return=minimal we return 204 on all http methods
             * else we return content
             */
            const prefer = req.headers.prefer || ''

            switch (prefer) {
                case 'return=minimal':
                    res.status(204)
                    return
                case 'return=representation':
                    break
                case 'return=link':
                    return this.generateDataLinks(req, res, data)
                case 'return=id':
                    return this.generateDataIds(req, res, data)
                default:
                    if (['PUT', 'PATCH', 'DELETE'].includes(req.method)) {
                        res.status(204)
                        return
                    }
                    if (req.method == 'POST' && data && data.length > 1) {
                        if (config.post_return_max_link && data.length <= config.post_return_max_link) {
                            return this.generateDataLinks(req, res, data)
                        } else {
                            res.status(204)
                            return
                        }
                    }
                    break
            }

            if (req.method != 'GET' || !this.expectedHAL(req))
                return this.generateOpenAPIResource(req, res, data)

            if (req.method === 'DELETE')
                return data

            return this.generateHALResource(req, res, data, responseModel(context.getHandler()))
        }))
    }

    private addLocationHeader(req: any, res: any, data): void {
        const path = collectionUrl(req)
        let id: number | string
        let length: number
        if (Array.isArray(data) && data.length == 2 && Array.isArray(data[0]) && Number.isInteger(data[1])) {
            if (data[0].length > 0 && 'id' in data[0][0])
                id = data[0][0]['id']
            length = data[0].length
        } else if (Array.isArray(data)) {
            // TODO: Have a good look if this breaks anything
            if (data.length > 0 && 'id' in data[0])
                id = data[0]['id']
            length = data.length
        } else if (typeof data === 'object') {
            if ('id' in data)
                id = data['id']
            length = 1
        }

        res.setHeader('Location', path + (id && length == 1 ? `/${id}` : ''))
    }

    private expectedHAL(req: any): boolean {
        const accept = (req.headers.accept || '').split(',')
        return accept.length == 1 && accept[0] === 'application/json' ? false : true
    }

    private generateOpenAPIResource(_req: any, res: any, data: any): CreateResponseDto<any> {
        const response: CreateResponseDto<any> = new CreateResponseDto<any>()

        res.setHeader('content-type', 'application/json')

        if (Array.isArray(data) && data.length == 2 && Array.isArray(data[0]) && Number.isInteger(data[1])) {
            response.data = data[0]
            response.total_count = data[1]
        } else if (Array.isArray(data)) {
            response.data = data
            response.total_count = data.length
        } else if (typeof data === 'object') {
            Object.assign(response, data)
        }

        return response
    }

    /**
     * Generates HAL+JSON resource from request data
     * @param req HTTP request object
     * @param data Date to be transformed
     * @param model response class of the handler
     * @private
     */
    private async generateHALResource(req: any, res: any, data: any, model?: Type<unknown>): Promise<any> {
        const page: string = (req.query[this.pageName] as string) ?? `${AppService.config.common.api_default_query_page}`
        const rows: string = (req.query[this.perPageName] as string) ?? `${AppService.config.common.api_default_query_rows}`

        const path = req.route.path
        const url = req.url.endsWith('/')
            ? req.url.slice(0, -1)
            : req.url
        const [urlPathWithSlash, urlQuery] = url.split('?')
        const urlPath = urlPathWithSlash.replace(/\/$/, '')

        // `<item>/@<field>` collections: their items are no resources of their own
        const lazyField = lazyFieldRequest(req)?.field
        const resName = lazyField ?? halRelName(path)
        // the objects of a singleton resource have no id, their urls are built from the parent id
        const parentField = singletonParentField(model)

        let resource

        res.setHeader('content-type', 'application/hal+json')

        if (Array.isArray(data)) {
            let totalCount: number = data.length
            if (data.length == 2 && Array.isArray(data[0]) && !isNaN(data[1])) {
                totalCount = data.pop()
                data = data.pop()
            }
            resource = halson('')
                .addLink('self', req.originalUrl)
            await forEachYield(data, (row: any) => {
                if (lazyField !== undefined || !parentField && !this.hasId(row)) {
                    resource.addEmbed(`ngcp:${resName}`, [row])
                    return
                }
                const link = parentField ? singletonUrl(urlPath, row[parentField]) : `${urlPath}/${row.id}`
                if (data.length == 1) {
                    resource.addLink(`ngcp:${resName}`, [{href: link}])
                } else {
                    resource.addLink(`ngcp:${resName}`, link)
                }
                resource.addEmbed(`ngcp:${resName}`, [halson(row).addLink('self', link)])
            })
            resource.addLink('collection', urlPath)
            resource['total_count'] = totalCount

            const pageCount = Math.ceil(totalCount / +rows)
            if (+page > 1) {
                resource.addLink('prev', this.pageLink(urlPath, urlQuery, +page - 1, rows))
            }
            if (+page < pageCount) {
                resource.addLink('next', this.pageLink(urlPath, urlQuery, +page + 1, rows))
            }
            return resource
        }

        resource = halson(data).addLink('self', url)
        if (parentField)
            resource.addLink('collection', this.removeParentId(urlPath))
        else if (this.hasId(data))
            resource.addLink('collection', this.removeResourceId(path, url))
        return resource
    }

    private hasId(row: any): boolean {
        return row?.id !== undefined && row.id !== null
    }

    /**
     * Link to another page of the collection, keeping the other query parameters (filters, tz)
     */
    private pageLink(urlPath: string, urlQuery: string | undefined, page: number, rows: string): string {
        const query = new URLSearchParams(urlQuery)
        query.delete(this.pageName)
        query.delete(this.perPageName)
        const others = query.toString()
        return `${urlPath}?${this.pageName}=${page}&${this.perPageName}=${rows}${others ? '&' + others : ''}`
    }

    private async generateDataLinks(req: any, res: any, data: any): Promise<CreateResponseDto<any>> {
        // a POST links the created items like its Location header, other methods keep the route pattern
        const path = req.method == 'POST' ? collectionUrl(req) : req.route.path
        const resource: CreateResponseDto<any> = new CreateResponseDto<any>()

        if (data && !Array.isArray(data))
            data = [data]

        const total_count = data.length
        resource.total_count = total_count

        if (total_count > 0 && !('id' in data[0]))
            return

        resource.links = data.map((e: any) => `${path}/${e.id}`)

        return req.method == 'GET' && this.expectedHAL(req)
            ? await this.generateHALResource(req, res, resource)
            : this.generateOpenAPIResource(req, res, resource)
    }

    private async generateDataIds(req: any, res: any, data: any): Promise<CreateResponseDto<any>> {
        const resource: CreateResponseDto<any> = new CreateResponseDto<any>()

        if (data && !Array.isArray(data))
            data = [data]

        const total_count = data.length
        resource.total_count = total_count

        if (total_count > 0 && !('id' in data[0]))
            return

        resource.ids = data.map((e: any) => e.id)

        return req.method == 'GET' && this.expectedHAL(req)
            ? await this.generateHALResource(req, res, resource)
            : this.generateOpenAPIResource(req, res, resource)
    }

    private removeResourceId(path: string, url: string): string {

        const pathArray = path.split('/')
        const urlArray = url.split('/')

        if (pathArray[pathArray.length - 1].startsWith(':'))
            urlArray.splice(-1, 1)

        return urlArray.join('/')
    }

    // the full collection of a singleton resource: `/api/v2/domains/5/preferences` -> `/api/v2/domains/preferences`
    private removeParentId(urlPath: string): string {
        const urlArray = urlPath.split('/')
        urlArray.splice(-2, 1)
        return urlArray.join('/')
    }
}

