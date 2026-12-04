import 'reflect-metadata';
import { describe,it,expect,vi,beforeEach,afterEach,beforeAll,afterAll } from 'vitest';
import { AuthGuard } from './auth.guard.js';
import { SessionService } from './session.service.js';
import { AuthRateLimitMiddleware } from './auth-rate-limit.middleware.js';
import { PasswordService } from './password.service.js';
import { randomUUID,randomBytes } from 'node:crypto';
import 'dotenv/config';
import { PrismaService } from '../prisma/prisma.service.js';
import { TokenService } from './token.service.js';
import { createHmac } from 'node:crypto';
describe('Security PostgreSQL integration',()=>{
let db:PrismaService;let service:SessionService;const token=new TokenService();const emails:string[]=[];const keys:string[]=[];const secret=randomBytes(48).toString('hex');
beforeAll(async()=>{vi.stubEnv('JWT_SECRET',secret);db=new PrismaService();await db.$connect();service=new SessionService(db,token)},60000);
afterAll(async()=>{try{if(db){await db.rateLimitCounter.deleteMany({where:{key:{in:keys}}});await db.user.deleteMany({where:{email:{in:emails}}})}}finally{await db?.$disconnect();vi.unstubAllEnvs()}},60000);
async function fixture(){const email=randomUUID()+'@example.com';emails.push(email);const u=await db.user.create({data:{email,passwordHash:'unused',firstName:'Test',lastName:'Security',emailVerified:true,isActive:true}});return {u,t:await service.createSession(u.id)}}
const read=(id:string)=>db.authSession.findUniqueOrThrow({where:{id}});
function rate(route='login'){const ip=randomUUID(),email=randomUUID()+'@example.com';const key=(scope:string,v:string)=>createHmac('sha256',secret).update(JSON.stringify(['rate-limit',route,scope,v])).digest('hex');const ik=key('ip',ip),ak=key('account',email);keys.push(ik,ak);const m=new AuthRateLimitMiddleware(db);const run=async()=>{let status=200;const res:any={setHeader:()=>{},status:(n:number)=>{status=n;return res},json:()=>{}};await m.use({originalUrl:'/auth/'+route,ip,body:{email},socket:{}} as never,res,()=>{});return status};return {ik,ak,run}}
it("IT131 - valid session ownership",async()=>{const {u,t}=await fixture();expect(await service.validateSession(u.id,t.sessionId)).toBe(true);},60000);
it("IT132 - foreign ownership",async()=>{const {t}=await fixture();expect(await service.validateSession(randomUUID(),t.sessionId)).toBe(false);},60000);
it("IT133 - revocation invalidates access",async()=>{const {u,t}=await fixture();await service.revokeSession(u.id,t.sessionId);expect(await service.validateSession(u.id,t.sessionId)).toBe(false);},60000);
it("IT134 - expired session invalid",async()=>{const {u,t}=await fixture();await db.authSession.update({where:{id:t.sessionId},data:{expiresAt:new Date(0)}});expect(await service.validateSession(u.id,t.sessionId)).toBe(false);},60000);
it("IT135 - rotation persists hash",async()=>{const {t}=await fixture();await service.refreshSession(t.refreshToken);expect(await db.consumedRefreshToken.findUnique({where:{tokenHash:token.hashRefreshToken(t.refreshToken)}})).toMatchObject({sessionId:t.sessionId});},60000);
it("IT136 - replay commits revocation",async()=>{const {t}=await fixture();await service.refreshSession(t.refreshToken);await expect(service.refreshSession(t.refreshToken)).rejects.toThrow();expect((await read(t.sessionId)).revokedAt).not.toBeNull();},60000);
it("IT137 - replacement token invalid after replay",async()=>{const {t}=await fixture();const n=await service.refreshSession(t.refreshToken);await expect(service.refreshSession(t.refreshToken)).rejects.toThrow();await expect(service.refreshSession(n.refreshToken)).rejects.toThrow();},60000);
it("IT138 - replay leaves other session",async()=>{const {u,t}=await fixture();const other=await service.createSession(u.id);await service.refreshSession(t.refreshToken);await expect(service.refreshSession(t.refreshToken)).rejects.toThrow();expect(await service.validateSession(u.id,other.sessionId)).toBe(true);},60000);
it("IT139 - unknown token leaves session",async()=>{const {u,t}=await fixture();await expect(service.refreshSession(randomBytes(32).toString("hex"))).rejects.toThrow();expect(await service.validateSession(u.id,t.sessionId)).toBe(true);},60000);
it("IT140 - multiple rotations retain history",async()=>{const {t}=await fixture();const n=await service.refreshSession(t.refreshToken);await service.refreshSession(n.refreshToken);expect(await db.consumedRefreshToken.count({where:{sessionId:t.sessionId}})).toBe(2);},60000);
it("IT141 - session deletion cascades history",async()=>{const {t}=await fixture();await service.refreshSession(t.refreshToken);await db.authSession.delete({where:{id:t.sessionId}});expect(await db.consumedRefreshToken.count({where:{sessionId:t.sessionId}})).toBe(0);},60000);
it("IT142 - concurrent replay revokes",async()=>{const {t}=await fixture();const r=await Promise.allSettled([service.refreshSession(t.refreshToken),service.refreshSession(t.refreshToken)]);expect(r.filter(x=>x.status==="fulfilled")).toHaveLength(1);expect((await read(t.sessionId)).revokedAt).not.toBeNull();},60000);
it("IT143 - rate persists both counters",async()=>{const r=rate();expect(await r.run()).toBe(200);expect(await db.rateLimitCounter.count({where:{key:{in:[r.ik,r.ak]}}})).toBe(2);},60000);
it("IT144 - rate increments",async()=>{const r=rate();await r.run();await r.run();expect((await db.rateLimitCounter.findUniqueOrThrow({where:{key:r.ak}})).count).toBe(2);},60000);
it("IT145 - account limit",async()=>{const r=rate();await db.rateLimitCounter.create({data:{key:r.ak,count:5,expiresAt:new Date(Date.now()+60000)}});expect(await r.run()).toBe(429);},60000);
it("IT146 - IP limit",async()=>{const r=rate();await db.rateLimitCounter.create({data:{key:r.ik,count:30,expiresAt:new Date(Date.now()+60000)}});expect(await r.run()).toBe(429);},60000);
it("IT147 - expired counter resets",async()=>{const r=rate();await r.run();await db.rateLimitCounter.update({where:{key:r.ak},data:{count:5,expiresAt:new Date(0)}});expect(await r.run()).toBe(200);expect((await db.rateLimitCounter.findUniqueOrThrow({where:{key:r.ak}})).count).toBe(1);},60000);
it("IT148 - atomic boundary",async()=>{const r=rate();await r.run();await db.rateLimitCounter.update({where:{key:r.ak},data:{count:4}});const results=await Promise.all([r.run(),r.run()]);expect(results.sort()).toEqual([200,429]);},60000);
it("IT149 - independent counters",async()=>{const a=rate(),b=rate();await a.run();await b.run();expect((await db.rateLimitCounter.findUniqueOrThrow({where:{key:b.ak}})).count).toBe(1);},60000);
it("IT150 - refresh has no account counter",async()=>{const r=rate("refresh");expect(await r.run()).toBe(200);expect(await db.rateLimitCounter.findUnique({where:{key:r.ak}})).toBeNull();},60000);
});
