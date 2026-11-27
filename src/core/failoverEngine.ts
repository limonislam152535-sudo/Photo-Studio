import { ApiProviderAccount, ProviderCategory, ProviderStatus } from '../types/studio';

export interface ProviderAttemptError {
  accountId: string;
  provider: string;
  accountLabel: string;
  errorType: 'quota_exhausted' | 'rate_limited' | 'auth_error' | 'connection_error' | 'server_error';
  message: string;
}

export interface FailoverResult<T> {
  success: boolean;
  data?: T;
  usedAccount?: ApiProviderAccount;
  updatedAccounts: ApiProviderAccount[];
  attempts: ProviderAttemptError[];
  finalError?: string;
}

export function getTodayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function getMonthKey(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

/**
 * Checks whether an API account is currently eligible for selection.
 */
export function isAccountEligible(
  account: ApiProviderAccount,
  category: ProviderCategory,
  allowPaidOperations: boolean,
  now = new Date()
): boolean {
  if (account.category !== category) return false;
  if (!account.enabled) return false;
  if (account.status === 'disabled' || account.status === 'auth_error' || account.status === 'needs_configuration') {
    return false;
  }
  if (account.status === 'quota_exhausted') {
    // Only auto-reactivate if a known resetDate has passed
    if (account.resetDate && new Date(account.resetDate).getTime() <= now.getTime()) {
      // eligible for re-check
    } else {
      return false;
    }
  }
  // Never automatically use paid providers if Free-Only is enforced
  if (account.billingMode === 'paid_allowed' && !allowPaidOperations) {
    // Still allow if operator explicitly marked this account as paid_allowed in Settings
    // Wait: Free-Only is per-provider AND global safety guard. If global Free-Only is enforced, block paid_allowed.
    return false;
  }

  // Must have API key configured unless Gemini server-side env fallback is explicitly selected
  if (!account.apiKey.trim() && account.provider !== 'gemini') {
    return false;
  }

  // Check local usage counters against configured daily/monthly/credit limits
  const today = getTodayKey(now);
  const month = getMonthKey(now);
  const dailyUsed = account.usageDate === today ? account.dailyUsage : 0;
  const monthlyUsed = account.usageMonth === month ? account.monthlyUsage : 0;

  if (account.dailyLimit > 0 && dailyUsed >= account.dailyLimit) return false;
  if (account.monthlyLimit > 0 && monthlyUsed >= account.monthlyLimit) return false;
  if (account.manualCreditLimit !== null && account.manualCreditLimit >= 0 && account.successfulCalls >= account.manualCreditLimit) {
    return false;
  }

  return true;
}

/**
 * Returns eligible accounts sorted by ascending Priority (1 = highest priority).
 */
export function getEligibleAccountsSorted(
  accounts: ApiProviderAccount[],
  category: ProviderCategory,
  allowPaidOperations: boolean,
  now = new Date()
): ApiProviderAccount[] {
  return accounts
    .filter((acc) => {
      // If account itself is free_only, allow even when allowPaidOperations is false;
      // if account is paid_allowed, require allowPaidOperations OR explicit per-account authorization
      const paidGate = acc.billingMode === 'free_only' ? true : allowPaidOperations;
      return isAccountEligible(acc, category, paidGate, now);
    })
    .sort((a, b) => a.priority - b.priority);
}

export function mapErrorToAccountStatus(
  errorType: ProviderAttemptError['errorType']
): ProviderStatus {
  switch (errorType) {
    case 'quota_exhausted':
      return 'quota_exhausted';
    case 'rate_limited':
    case 'server_error':
      return 'temporarily_unavailable';
    case 'auth_error':
      return 'auth_error';
    case 'connection_error':
      return 'connection_error';
  }
}

export function isRetryableWithNextProvider(errorType: ProviderAttemptError['errorType']): boolean {
  // All provider-specific errors (quota, rate limit, auth on account A, temporary unavailability)
  // allow moving to the NEXT eligible account, while never retrying the same failing credential repeatedly.
  return (
    errorType === 'quota_exhausted' ||
    errorType === 'rate_limited' ||
    errorType === 'auth_error' ||
    errorType === 'server_error' ||
    errorType === 'connection_error'
  );
}

/**
 * Executes an operation sequentially across priority-ordered accounts with automatic failover.
 * Uses only ONE provider at a time and stops immediately on success.
 */
export async function executeWithProviderFailover<T>(
  accounts: ApiProviderAccount[],
  category: ProviderCategory,
  allowPaidOperations: boolean,
  executor: (account: ApiProviderAccount) => Promise<{
    ok: boolean;
    data?: T;
    errorType?: ProviderAttemptError['errorType'];
    errorMessage?: string;
    reportedRemainingCredits?: number | null;
  }>,
  now = new Date()
): Promise<FailoverResult<T>> {
  let workingAccounts = accounts.map((a) => ({ ...a }));
  const candidates = getEligibleAccountsSorted(workingAccounts, category, allowPaidOperations, now);

  if (candidates.length === 0) {
    return {
      success: false,
      updatedAccounts: workingAccounts,
      attempts: [],
      finalError: 'NO_ELIGIBLE_PROVIDER',
    };
  }

  const attempts: ProviderAttemptError[] = [];
  const today = getTodayKey(now);
  const month = getMonthKey(now);

  for (const candidate of candidates) {
    const res = await executor(candidate);
    if (res.ok && res.data !== undefined) {
      workingAccounts = workingAccounts.map((acc) => {
        if (acc.id !== candidate.id) return acc;
        const dailyUsage = (acc.usageDate === today ? acc.dailyUsage : 0) + 1;
        const monthlyUsage = (acc.usageMonth === month ? acc.monthlyUsage : 0) + 1;
        return {
          ...acc,
          status: 'active',
          successfulCalls: acc.successfulCalls + 1,
          dailyUsage,
          monthlyUsage,
          usageDate: today,
          usageMonth: month,
          lastSuccessfulAt: now.toISOString(),
          lastError: null,
          verifiedRemainingCredits:
            res.reportedRemainingCredits !== undefined ? res.reportedRemainingCredits : acc.verifiedRemainingCredits,
          usageSource:
            res.reportedRemainingCredits !== undefined && res.reportedRemainingCredits !== null
              ? 'provider_reported'
              : acc.usageSource,
        };
      });

      return {
        success: true,
        data: res.data,
        usedAccount: workingAccounts.find((a) => a.id === candidate.id),
        updatedAccounts: workingAccounts,
        attempts,
      };
    }

    const errType = res.errorType || 'connection_error';
    const errMsg = res.errorMessage || 'Provider request failed';
    const newStatus = mapErrorToAccountStatus(errType);

    attempts.push({
      accountId: candidate.id,
      provider: candidate.provider,
      accountLabel: candidate.accountLabel,
      errorType: errType,
      message: errMsg,
    });

    workingAccounts = workingAccounts.map((acc) => {
      if (acc.id !== candidate.id) return acc;
      return {
        ...acc,
        status: newStatus,
        failedCalls: acc.failedCalls + 1,
        lastError: errMsg,
      };
    });

    if (!isRetryableWithNextProvider(errType)) {
      break;
    }
  }

  return {
    success: false,
    updatedAccounts: workingAccounts,
    attempts,
    finalError:
      attempts.length > 0
        ? `All ${attempts.length} eligible provider(s) failed. Last error: ${attempts[attempts.length - 1].message}`
        : 'ALL_PROVIDERS_EXHAUSTED',
  };
}

export function getEstimatedRemainingCredits(account: ApiProviderAccount): {
  remaining: number | null;
  source: 'provider_reported' | 'estimated' | 'untracked';
} {
  if (account.usageSource === 'provider_reported' && account.verifiedRemainingCredits !== null) {
    return { remaining: account.verifiedRemainingCredits, source: 'provider_reported' };
  }
  if (account.manualCreditLimit !== null && account.manualCreditLimit >= 0) {
    return {
      remaining: Math.max(0, account.manualCreditLimit - account.successfulCalls),
      source: 'estimated',
    };
  }
  if (account.monthlyLimit > 0) {
    const month = getMonthKey();
    const used = account.usageMonth === month ? account.monthlyUsage : 0;
    return {
      remaining: Math.max(0, account.monthlyLimit - used),
      source: 'estimated',
    };
  }
  return { remaining: null, source: 'untracked' };
}
