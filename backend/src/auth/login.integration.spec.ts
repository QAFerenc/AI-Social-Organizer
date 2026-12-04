import 'reflect-metadata';
import 'dotenv/config';
import { randomUUID,randomBytes } from 'node:crypto';
import { describe,it,expect,beforeAll,afterAll,vi } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { PasswordService } from './password.service.js';
import { TokenService } from './token.service.js';
import { SessionService } from './session.service.js';
import { LoginService } from './login.service.js';
describe('Login PostgreSQL integration',()=>{
 let db:PrismaService;let sessions:SessionService;let login:LoginService;
 const token=new TokenService();const password=new PasswordService();
 const pass='IntegrationPassword2026!';const emails:string[]=[];let hash:string;
 beforeAll(async()=>{vi.stubEnv('JWT_SECRET',randomBytes(48).toString('hex'));db=new PrismaService();await db.$connect();hash=await password.hashPassword(pass);sessions=new SessionService(db,token);login=new LoginService(db,password,sessions,token);},60000);
 afterAll(async()=>{try{if(db){try{await db.user.deleteMany({where:{email:{in:emails}}});}finally{await db.$disconnect();}}}finally{vi.unstubAllEnvs();}},60000);
 async function account(flags:{isActive?:boolean;emailVerified?:boolean}={}){const email='login-it-'+randomUUID()+'@example.com';emails.push(email);return db.user.create({data:{email,passwordHash:hash,firstName:'Test',lastName:'Login',isActive:true,emailVerified:true,...flags}});}
 async function fixture(){const user=await account();const t=await login.login({email:user.email,password:pass});return {user,t};}
 const read=(id:string)=>db.authSession.findUniqueOrThrow({where:{id}});

  it('IT111 - valid credentials create session', async () => { const {user,t}=await fixture();expect((await read(t.sessionId)).userId).toBe(user.id);expect(await token.verifyAccessToken(t.accessToken)).toEqual({sub:user.id,sid:t.sessionId,type:'access'}); }, 60000);
  it('IT112 - normalized email', async () => { const u=await account();const t=await login.login({email:' '+u.email.toUpperCase()+' ',password:pass});expect((await read(t.sessionId)).userId).toBe(u.id); }, 60000);
  it('IT113 - wrong password creates no session', async () => { const u=await account();await expect(login.login({email:u.email,password:'wrong'})).rejects.toBeInstanceOf(UnauthorizedException);expect(await db.authSession.count({where:{userId:u.id}})).toBe(0); }, 60000);
  it('IT114 - unknown account', async () => { await expect(login.login({email:randomUUID()+'@example.com',password:pass})).rejects.toThrow('Invalid email or password'); }, 60000);
  it('IT115 - unverified account', async () => { const u=await account({emailVerified:false});await expect(login.login({email:u.email,password:pass})).rejects.toBeInstanceOf(UnauthorizedException);expect(await db.authSession.count({where:{userId:u.id}})).toBe(0); }, 60000);
  it('IT116 - inactive account', async () => { const u=await account({isActive:false});await expect(login.login({email:u.email,password:pass})).rejects.toBeInstanceOf(UnauthorizedException);expect(await db.authSession.count({where:{userId:u.id}})).toBe(0); }, 60000);
  it('IT117 - only refresh hash persisted', async () => { const {t}=await fixture();const r=await read(t.sessionId);expect(r.refreshTokenHash).toBe(token.hashRefreshToken(t.refreshToken));expect(JSON.stringify(r)).not.toContain(t.refreshToken); }, 60000);
  it('IT118 - seven day expiry', async () => { const {t}=await fixture();const r=await read(t.sessionId);expect(r.expiresAt).toEqual(t.refreshExpiresAt);expect(r.expiresAt.getTime()-r.lastUsedAt!.getTime()).toBe(604800000); }, 60000);
  it('IT119 - refresh rotates hash', async () => { const {t}=await fixture();const n=await login.refresh(t.refreshToken);expect(n.sessionId).toBe(t.sessionId);expect(n.refreshToken).not.toBe(t.refreshToken);expect((await read(t.sessionId)).refreshTokenHash).toBe(token.hashRefreshToken(n.refreshToken)); }, 60000);
  it('IT120 - old refresh rejected', async () => { const {t}=await fixture();await login.refresh(t.refreshToken);await expect(login.refresh(t.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException);expect((await read(t.sessionId)).revokedAt).not.toBeNull(); }, 60000);
  it('IT121 - refresh preserves expiry', async () => { const {t}=await fixture();expect((await login.refresh(t.refreshToken)).refreshExpiresAt).toEqual(t.refreshExpiresAt); }, 60000);
  it('IT122 - expired session rejected', async () => { const {user,t}=await fixture();await db.authSession.update({where:{id:t.sessionId},data:{expiresAt:new Date(0)}});await expect(login.refresh(t.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException);expect(await sessions.validateSession(user.id,t.sessionId)).toBe(false); }, 60000);
  it('IT123 - logout revokes session', async () => { const {user,t}=await fixture();await login.logout(t.accessToken);expect((await read(t.sessionId)).revokedAt).not.toBeNull();expect(await sessions.validateSession(user.id,t.sessionId)).toBe(false); }, 60000);
  it('IT124 - revoked refresh rejected', async () => { const {t}=await fixture();await login.logout(t.accessToken);await expect(login.refresh(t.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException); }, 60000);
  it('IT125 - logout leaves other session active', async () => { const {user,t}=await fixture();const other=await sessions.createSession(user.id);await login.logout(t.accessToken);expect(await sessions.validateSession(user.id,other.sessionId)).toBe(true); }, 60000);
  it('IT126 - logout all revokes own sessions only', async () => { const {user,t}=await fixture();const other=await sessions.createSession(user.id);const unrelated=await fixture();await login.logoutAll(t.accessToken);expect(await sessions.validateSession(user.id,t.sessionId)).toBe(false);expect(await sessions.validateSession(user.id,other.sessionId)).toBe(false);expect(await sessions.validateSession(unrelated.user.id,unrelated.t.sessionId)).toBe(true); }, 60000);
  it('IT127 - cross user session rejected', async () => { const {t}=await fixture();const other=await account();expect(await sessions.validateSession(other.id,t.sessionId)).toBe(false);await sessions.revokeSession(other.id,t.sessionId);expect((await read(t.sessionId)).revokedAt).toBeNull(); }, 60000);
  it('IT128 - deactivation invalidates session', async () => { const {user,t}=await fixture();await db.user.update({where:{id:user.id},data:{isActive:false}});expect(await sessions.validateSession(user.id,t.sessionId)).toBe(false);await expect(login.refresh(t.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException); }, 60000);
  it('IT129 - concurrent refresh succeeds once', async () => { const {t}=await fixture();const results=await Promise.allSettled([login.refresh(t.refreshToken),login.refresh(t.refreshToken)]);const wins=results.filter(r=>r.status==='fulfilled');const losses=results.filter(r=>r.status==='rejected');expect(wins).toHaveLength(1);expect(losses).toHaveLength(1);if(wins[0]?.status==='fulfilled')expect((await read(t.sessionId)).refreshTokenHash).toBe(token.hashRefreshToken(wins[0].value.refreshToken));if(losses[0]?.status==='rejected')expect(losses[0].reason).toBeInstanceOf(UnauthorizedException); }, 60000);
  it('IT130 - user deletion cascades sessions', async () => { const {user,t}=await fixture();await db.user.delete({where:{id:user.id}});expect(await db.authSession.findUnique({where:{id:t.sessionId}})).toBeNull(); }, 60000);
});
