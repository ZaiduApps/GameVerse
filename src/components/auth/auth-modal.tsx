'use client';

import React, { useEffect, useState } from 'react';
import { AppModal, AppModalNotice } from '@/components/ui/app-modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/context/auth-context';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import {
  AlertCircle,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  User,
  UserPlus,
} from 'lucide-react';
import type { ApiResponse, AuthData } from '@/types';
import { trackedApiFetch } from '@/lib/api';
import { getDeviceHeaders, getDeviceId, getDeviceName } from '@/lib/auth-device';
import { buildAuthFailureToast, describeAuthFailure, describeFetchException } from '@/lib/auth-errors';
import { AUTH_REQUEST_TIMEOUT_MS } from '@/lib/auth-session';

interface AuthModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultTab?: 'login' | 'register';
}

async function readEnvelope<T>(res: Response): Promise<ApiResponse<T> | null> {
  try {
    return (await res.json()) as ApiResponse<T>;
  } catch {
    return null;
  }
}

export default function AuthModal({ open, onOpenChange, defaultTab = 'login' }: AuthModalProps) {
  const { login } = useAuth();
  const { toast } = useToast();

  const [activeTab, setActiveTab] = useState<'login' | 'register'>(defaultTab);
  const [method, setMethod] = useState<'password' | 'email'>('password');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSendingCode, setIsSendingCode] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');

  const [countdown, setCountdown] = useState(0);

  useEffect(() => {
    if (open) {
      setActiveTab(defaultTab);
      setFormError(null);
      setShowPassword(false);
    }
  }, [open, defaultTab]);

  useEffect(() => {
    let timer: NodeJS.Timeout | undefined;
    if (countdown > 0) {
      timer = setTimeout(() => setCountdown((prev) => prev - 1), 1000);
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [countdown]);

  const resetForm = () => {
    setEmail('');
    setUsername('');
    setPassword('');
    setCode('');
    setName('');
    setFormError(null);
    setShowPassword(false);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setFormError(null);
      setShowPassword(false);
    }
    onOpenChange(nextOpen);
  };

  const handleTabChange = (nextTab: 'login' | 'register') => {
    setActiveTab(nextTab);
    setFormError(null);
    setShowPassword(false);
  };

  const handleMethodChange = (nextMethod: 'password' | 'email') => {
    setMethod(nextMethod);
    setFormError(null);
  };

  const clearFormError = () => {
    if (formError) setFormError(null);
  };

  const handleSendCode = async () => {
    if (!email) {
      setFormError('请输入邮箱地址');
      toast({ variant: 'destructive', title: '请输入邮箱地址' });
      return;
    }

    setFormError(null);
    setIsSendingCode(true);
    try {
      const type = activeTab === 'login' ? 'login' : 'register';
      const res = await trackedApiFetch('/auth/send-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email, type }),
        timeoutMs: AUTH_REQUEST_TIMEOUT_MS,
        logKey: 'auth.send-code',
      });

      const json = await readEnvelope<{ message: string }>(res);
      if (json?.code === 0) {
        toast({ title: '验证码已发送', description: json.data?.message || '请检查邮箱' });
        setCountdown(60);
        return;
      }

      // 429：服务端限流，给出可读文案；有 Retry-After 时直接用倒计时锁住按钮。
      const failure = describeAuthFailure(res, json, '请稍后重试');
      setFormError(failure.message);
      toast({ variant: 'destructive', ...buildAuthFailureToast('send-code', failure) });
      if (failure.retryAfterSeconds && failure.retryAfterSeconds > 0) {
        setCountdown(Math.min(failure.retryAfterSeconds, 600));
      }
    } catch (error) {
      const exception = describeFetchException(error);
      setFormError(exception.message);
      toast({ variant: 'destructive', title: '网络请求失败', description: exception.message });
    } finally {
      setIsSendingCode(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setIsSubmitting(true);

    try {
      let url = '/auth/login';
      let body: Record<string, unknown> = {
        username,
        password,
        device_id: getDeviceId(),
        device_name: getDeviceName(),
      };

      if (method === 'email') {
        url = '/auth/login-by-email';
        body = {
          email,
          code,
          device_id: getDeviceId(),
          device_name: getDeviceName(),
        };
      }

      const res = await trackedApiFetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getDeviceHeaders(),
        },
        body: JSON.stringify(body),
        timeoutMs: AUTH_REQUEST_TIMEOUT_MS,
        logKey: 'auth.login',
      });

      const json = await readEnvelope<AuthData>(res);
      if (json?.code === 0 && json.data) {
        login(json.data);
        toast({ title: '已登录', description: `欢迎回来，${json.data.user.name || json.data.user.username}` });
        handleOpenChange(false);
        resetForm();
        return;
      }

      const failure = describeAuthFailure(res, json, '请检查账号信息');
      setFormError(failure.message);
      toast({ variant: 'destructive', ...buildAuthFailureToast('login', failure) });
    } catch (error) {
      const exception = describeFetchException(error);
      setFormError(exception.message);
      toast({ variant: 'destructive', title: '网络请求失败', description: exception.message });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setIsSubmitting(true);

    try {
      let url = '/auth/register';
      let body: Record<string, unknown> = { username, email, password, name };

      if (method === 'email') {
        url = '/auth/register-by-email';
        body = { email, code, username, password, name };
      }

      const res = await trackedApiFetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        timeoutMs: AUTH_REQUEST_TIMEOUT_MS,
        logKey: 'auth.register',
      });

      const json = await readEnvelope<AuthData>(res);
      if (json?.code === 0 && json.data) {
        login(json.data);
        toast({ title: '注册成功', description: '账号已创建并自动登录' });
        handleOpenChange(false);
        resetForm();
        return;
      }

      const failure = describeAuthFailure(res, json, '请稍后重试');
      setFormError(failure.message);
      toast({ variant: 'destructive', ...buildAuthFailureToast('register', failure) });
    } catch (error) {
      const exception = describeFetchException(error);
      setFormError(exception.message);
      toast({ variant: 'destructive', title: '网络请求失败', description: exception.message });
    } finally {
      setIsSubmitting(false);
    }
  };

  const isLogin = activeTab === 'login';

  return (
    <AppModal
      open={open}
      onOpenChange={handleOpenChange}
      size="sm"
      icon={isLogin ? <ShieldCheck className="h-5 w-5" /> : <UserPlus className="h-5 w-5" />}
      iconTone="primary"
      title={isLogin ? '登录账号' : '创建账号'}
      description={isLogin ? '登录后可同步收藏、评论和消息。' : '注册后即可参与社区互动。'}
      footer={
        <div className="flex w-full items-center justify-center gap-1.5 text-xs text-muted-foreground">
          <span>{isLogin ? '还没有账号？' : '已有账号？'}</span>
          <button
            type="button"
            onClick={() => handleTabChange(isLogin ? 'register' : 'login')}
            disabled={isSubmitting}
            className="font-medium text-primary transition-colors hover:underline disabled:opacity-50"
          >
            {isLogin ? '立即注册' : '返回登录'}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Segmented Login / Register switcher */}
        <div role="tablist" aria-label="账号操作" className="grid grid-cols-2 rounded-xl bg-muted/60 p-1">
          <button
            type="button"
            role="tab"
            aria-selected={isLogin}
            onClick={() => handleTabChange('login')}
            className={cn(
              'rounded-lg py-1.5 text-sm font-medium transition-colors',
              isLogin
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            登录
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!isLogin}
            onClick={() => handleTabChange('register')}
            className={cn(
              'rounded-lg py-1.5 text-sm font-medium transition-colors',
              !isLogin
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            注册
          </button>
        </div>

        {/* Understated auth-method toggle */}
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-border/60 bg-muted/40 p-1">
          <button
            type="button"
            onClick={() => handleMethodChange('password')}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition-colors',
              method === 'password'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Lock className="h-3.5 w-3.5" />
            密码{isLogin ? '登录' : '注册'}
          </button>
          <button
            type="button"
            onClick={() => handleMethodChange('email')}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition-colors',
              method === 'email'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Mail className="h-3.5 w-3.5" />
            邮箱验证码
          </button>
        </div>

        {formError ? (
          <div role="alert">
            <AppModalNotice tone="red" icon={<AlertCircle className="h-4 w-4" />}>
              {formError}
            </AppModalNotice>
          </div>
        ) : null}

        {isLogin ? (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            {method === 'password' ? (
              <>
                <div className="grid gap-1.5">
                  <Label htmlFor="login-username">用户名</Label>
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="login-username"
                      autoComplete="username"
                      placeholder="请输入用户名"
                      className="h-10 rounded-xl pl-9"
                      value={username}
                      onChange={(e) => {
                        clearFormError();
                        setUsername(e.target.value);
                      }}
                      required
                      disabled={isSubmitting}
                    />
                  </div>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="login-password">密码</Label>
                  <div className="relative">
                    <KeyRound className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="请输入密码"
                      className="h-10 rounded-xl pl-9 pr-10"
                      value={password}
                      onChange={(e) => {
                        clearFormError();
                        setPassword(e.target.value);
                      }}
                      required
                      disabled={isSubmitting}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? '隐藏密码' : '显示密码'}
                      disabled={isSubmitting}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="grid gap-1.5">
                  <Label htmlFor="login-email">邮箱地址</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="login-email"
                      type="email"
                      autoComplete="email"
                      placeholder="user@apks.cc"
                      className="h-10 rounded-xl pl-9"
                      value={email}
                      onChange={(e) => {
                        clearFormError();
                        setEmail(e.target.value);
                      }}
                      required
                      disabled={isSubmitting}
                    />
                  </div>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="login-code">验证码</Label>
                  <div className="flex gap-2">
                    <div className="relative flex-grow">
                      <KeyRound className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="login-code"
                        autoComplete="one-time-code"
                        placeholder="6 位验证码"
                        className="h-10 rounded-xl pl-9"
                        value={code}
                        onChange={(e) => {
                          clearFormError();
                          setCode(e.target.value);
                        }}
                        required
                        disabled={isSubmitting}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleSendCode}
                      disabled={countdown > 0 || isSendingCode || isSubmitting}
                      className="h-10 min-w-[104px] rounded-xl"
                    >
                      {isSendingCode ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                      {countdown > 0 ? `${countdown}s` : isSendingCode ? '发送中…' : '发送验证码'}
                    </Button>
                  </div>
                </div>
              </>
            )}

            <Button
              type="submit"
              className="h-10 w-full rounded-xl font-medium"
              disabled={isSubmitting}
              aria-busy={isSubmitting}
            >
              {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {isSubmitting ? '登录中…' : '登录'}
            </Button>
          </form>
        ) : (
          <form onSubmit={handleRegisterSubmit} className="space-y-4">
            <div className="grid gap-1.5">
              <Label htmlFor="reg-username">用户名</Label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="reg-username"
                  autoComplete="username"
                  placeholder="3-20 个字符"
                  value={username}
                  onChange={(e) => {
                    clearFormError();
                    setUsername(e.target.value);
                  }}
                  className="h-10 rounded-xl pl-9"
                  required
                  disabled={isSubmitting}
                />
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="reg-email">邮箱地址</Label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="reg-email"
                  type="email"
                  autoComplete="email"
                  placeholder="user@apks.cc"
                  value={email}
                  onChange={(e) => {
                    clearFormError();
                    setEmail(e.target.value);
                  }}
                  className="h-10 rounded-xl pl-9"
                  required
                  disabled={isSubmitting}
                />
              </div>
            </div>

            {method === 'email' ? (
              <div className="grid gap-1.5">
                <Label htmlFor="reg-code">邮箱验证码</Label>
                <div className="flex gap-2">
                  <div className="relative flex-grow">
                    <KeyRound className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="reg-code"
                      autoComplete="one-time-code"
                      placeholder="6 位验证码"
                      value={code}
                      onChange={(e) => {
                        clearFormError();
                        setCode(e.target.value);
                      }}
                      className="h-10 rounded-xl pl-9"
                      required
                      disabled={isSubmitting}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleSendCode}
                    disabled={countdown > 0 || isSendingCode || isSubmitting}
                    className="h-10 min-w-[104px] rounded-xl"
                  >
                    {isSendingCode ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                    {countdown > 0 ? `${countdown}s` : isSendingCode ? '发送中…' : '发送验证码'}
                  </Button>
                </div>
              </div>
            ) : null}

            <div className="grid gap-1.5">
              <Label htmlFor="reg-password">密码</Label>
              <div className="relative">
                <KeyRound className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="reg-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="至少 6 位，建议字母+数字"
                  value={password}
                  onChange={(e) => {
                    clearFormError();
                    setPassword(e.target.value);
                  }}
                  className="h-10 rounded-xl pl-9 pr-10"
                  required={method === 'password'}
                  disabled={isSubmitting}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? '隐藏密码' : '显示密码'}
                  disabled={isSubmitting}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="reg-name">显示名称（可选）</Label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="reg-name"
                  autoComplete="nickname"
                  placeholder="公开显示的昵称"
                  value={name}
                  onChange={(e) => {
                    clearFormError();
                    setName(e.target.value);
                  }}
                  className="h-10 rounded-xl pl-9"
                  disabled={isSubmitting}
                />
              </div>
            </div>

            <Button
              type="submit"
              className="h-10 w-full rounded-xl font-medium"
              disabled={isSubmitting}
              aria-busy={isSubmitting}
            >
              {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {isSubmitting ? '注册中…' : '注册'}
            </Button>
          </form>
        )}
      </div>
    </AppModal>
  );
}
