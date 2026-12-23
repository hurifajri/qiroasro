'use client';

import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Link, useRouter } from '@/i18n/navigation';

import { markOfflineDeletionsDoneAction } from '../services/teach-actions';
import type { Tier2ExportAdminData } from '../services/tier2-export-queries';

type Tier2ExportAdminProps = Readonly<{
  data: Tier2ExportAdminData;
}>;

export function Tier2ExportAdmin({ data }: Tier2ExportAdminProps) {
  const t = useTranslations('pilot_teach.exports');
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function toggleItem(id: string, checked: boolean) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }

  function handleMarkDone() {
    setMessage(null);
    setError(null);
    startTransition(async () => {
      const result = await markOfflineDeletionsDoneAction({
        exportItemIds: [...selectedIds],
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSelectedIds(new Set());
      setMessage(t('marked_done_success', { count: result.data.updatedCount }));
      router.refresh();
    });
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t('title')}
          </h1>
          <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>
        <Button asChild variant="outline" className="min-h-11">
          <Link href="/teach">{t('back_to_teach')}</Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('cli_title')}</CardTitle>
          <CardDescription>
            {t('eligible_summary', { count: data.eligibleCount })}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <pre className="overflow-x-auto rounded-md border bg-muted/40 p-3 font-mono text-xs">
            {
              'pnpm export:tier2 --operator-email <admin@domain> --purpose "<purpose>" --out <dir>'
            }
          </pre>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('pending_title')}</CardTitle>
          <CardDescription>{t('pending_description')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {data.pendingOfflineDeletions.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('pending_empty')}
            </p>
          ) : (
            <ul className="space-y-2">
              {data.pendingOfflineDeletions.map((item) => {
                const isChecked = selectedIds.has(item.id);
                return (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-sm"
                  >
                    <label className="flex items-start gap-3">
                      <Checkbox
                        checked={isChecked}
                        onCheckedChange={(checked) => {
                          toggleItem(item.id, checked === true);
                        }}
                      />
                      <div className="space-y-0.5">
                        <p className="font-mono text-xs font-medium">
                          {item.exportFileRef}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {t('exported_at', {
                            date: item.exportedAt.slice(0, 10),
                          })}{' '}
                          · {t('due_by', { date: item.dueByIso.slice(0, 10) })}
                        </p>
                      </div>
                    </label>
                    <Badge variant="outline">
                      {item.isSubmissionDeleted
                        ? t('reason_deleted')
                        : t('reason_revoked')}
                    </Badge>
                  </li>
                );
              })}
            </ul>
          )}

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          {message ? (
            <p role="status" className="text-sm text-foreground">
              {message}
            </p>
          ) : null}
        </CardContent>
        {data.pendingOfflineDeletions.length > 0 ? (
          <CardFooter>
            <Button
              type="button"
              disabled={isPending || selectedIds.size === 0}
              className="min-h-11"
              onClick={handleMarkDone}
            >
              {isPending ? t('marking') : t('mark_done_button')}
            </Button>
          </CardFooter>
        ) : null}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('logs_title')}</CardTitle>
        </CardHeader>
        <CardContent>
          {data.exportLogs.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('logs_empty')}</p>
          ) : (
            <ul className="space-y-2">
              {data.exportLogs.map((log) => (
                <li
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
                >
                  <div>
                    <p className="font-medium">{log.purpose}</p>
                    <p className="text-xs text-muted-foreground">
                      {log.exportedAt.slice(0, 10)}
                    </p>
                  </div>
                  <Badge variant="secondary">
                    {t('items_count', { count: log.itemCount })}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
