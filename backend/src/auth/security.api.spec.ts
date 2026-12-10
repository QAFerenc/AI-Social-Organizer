import 'reflect-metadata';
import { describe,it,expect,vi,beforeEach,afterEach,beforeAll,afterAll } from 'vitest';

import { SessionService } from './session.service.js';


import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AuthModule } from './auth.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TokenService } from './token.service.js';
import { UsersService } from '../users/users.service.js';
import { LoginService } from './login.service.js';
describe('Security HTTP API',()=>{
let app:INestApplication;const uid=randomUUID(),sid=randomUUID();const origin='http://localhost:5173';
const db={$queryRaw:vi.fn(),$executeRaw:vi.fn()};const token={verifyAccessToken:vi.fn()};const session={validateSession:vi.fn()};const users={findById:vi.fn()};const login={login:vi.fn(),refresh:vi.fn(),logout:vi.fn(),logoutAll:vi.fn()};
const post=(path:string)=>request(app.getHttpServer()).post('/auth/'+path).set('Origin',origin);
const me=()=>request(app.getHttpServer()).get('/auth/me');
beforeAll(async()=>{const m=await Test.createTestingModule({imports:[AuthModule]}).overrideProvider(PrismaService).useValue(db).overrideProvider(TokenService).useValue(token).overrideProvider(SessionService).useValue(session).overrideProvider(UsersService).useValue(users).overrideProvider(LoginService).useValue(login).compile();app=m.createNestApplication();app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init()});
beforeEach(()=>{vi.resetAllMocks();vi.stubEnv('JWT_SECRET','x'.repeat(48));vi.stubEnv('FRONTEND_URL',origin);db.$queryRaw.mockResolvedValue([{count:1}]);db.$executeRaw.mockResolvedValue(0);token.verifyAccessToken.mockResolvedValue({sub:uid,sid});session.validateSession.mockResolvedValue(true);users.findById.mockResolvedValue({id:uid,email:'a@example.com',firstName:'A',lastName:'B',timezone:'UTC',emailVerified:true,isActive:true,passwordHash:'secret'});login.login.mockResolvedValue({accessToken:'jwt',refreshToken:'a'.repeat(64),expiresIn:900,refreshExpiresAt:new Date(Date.now()+60000)});});
afterEach(()=>vi.unstubAllEnvs());afterAll(async()=>{await app?.close()});
it("API041 - profile requires token",async()=>{await me().expect(401);});
it("API042 - profile rejects wrong scheme",async()=>{await me().set("Authorization","Basic abc").expect(401);});
it("API043 - profile rejects invalid UUID",async()=>{token.verifyAccessToken.mockResolvedValue({sub:"bad",sid});await me().set("Authorization","Bearer jwt").expect(401);});
it("API044 - profile rejects revoked session",async()=>{session.validateSession.mockResolvedValue(false);await me().set("Authorization","Bearer jwt").expect(401);});
it("API045 - profile uses verified identity",async()=>{await me().set("Authorization","Bearer jwt").expect(200);expect(users.findById).toHaveBeenCalledWith(uid);});
it("API046 - profile excludes hash",async()=>{const r=await me().set("Authorization","Bearer jwt").expect(200);expect(r.body).not.toHaveProperty("passwordHash");});
it("API047 - refresh missing cookie",async()=>{await post("refresh").expect(401);expect(login.refresh).not.toHaveBeenCalled();});
it("API048 - refresh malformed cookie",async()=>{await post("refresh").set("Cookie","aso_refresh_token=bad").expect(401);});
it("API049 - refresh duplicate cookie",async()=>{await post("refresh").set("Cookie",("aso_refresh_token="+"a".repeat(64)+"; ").repeat(2)).expect(401);});
it("API050 - login rate denied",async()=>{db.$queryRaw.mockResolvedValue([]);await post("login").send({email:"a@example.com",password:"pass"}).expect(429);expect(login.login).not.toHaveBeenCalled();});
it("API051 - register rate denied",async()=>{db.$queryRaw.mockResolvedValue([]);await post("register").expect(429);});
it("API052 - refresh rate denied",async()=>{db.$queryRaw.mockResolvedValue([]);await post("refresh").expect(429);});
it("API053 - verification rate denied",async()=>{db.$queryRaw.mockResolvedValue([]);await post("verify-email").expect(429);});
it("API054 - resend rate denied",async()=>{db.$queryRaw.mockResolvedValue([]);await post("resend-verification").expect(429);});
it("API055 - foreign login origin",async()=>{await post("login").set("Origin","https://foreign.example").send({email:"a@example.com",password:"pass"}).expect(403);});
it("API056 - foreign refresh origin",async()=>{await post("refresh").set("Origin","https://foreign.example").expect(403);});
it("API057 - missing refresh origin",async()=>{await request(app.getHttpServer()).post("/auth/refresh").expect(403);});
it("API058 - rate error no store",async()=>{db.$queryRaw.mockResolvedValue([]);await post("login").expect(429).expect("Cache-Control","no-store");});
it("API059 - DB error no store",async()=>{db.$queryRaw.mockRejectedValue(new Error("private"));const r=await post("login").expect(503).expect("Cache-Control","no-store");expect(r.text).not.toContain("private");});
it("API060 - login success no store",async()=>{await post("login").send({email:"a@example.com",password:"pass"}).expect(200).expect("Cache-Control","no-store");});
});
