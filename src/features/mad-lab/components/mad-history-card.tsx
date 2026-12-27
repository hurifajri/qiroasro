'use client';

import { Trash2Icon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

import type { MadLabSessionSummary } from '../types';

type MadHistoryCardProps = Readonly<{
  sessions: readonly MadLabSessionSummary[];
  activeSessionId: string | null;
  onSelectSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => Promise<string | null>;
}>;

export function MadHistoryCard({
  sessions,
  activeSessionId,
  onSelectSession,
  onDeleteSession,
}: MadHistoryCardProps) {
  const t = useTranslations('mad_lab');
  const [pendingDelete, setPendingDelete] =
    useState<MadLabSessionSummary | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const isDeleting = pendingDelete !== null && deletingId === pendingDelete.id;

  function closeDialog(): void {
    if (deletingId !== null) return;
    setDeleteError(null);
    setPendingDelete(null);
  }

  async function handleConfirmDelete(): Promise<void> {
    if (!pendingDelete) return;
    const targetId = pendingDelete.id;
    setDeleteError(null);
    setDeletingId(targetId);
    const error = await onDeleteSession(targetId);
    setDeletingId(null);
    if (error !== null) {
      setDeleteError(error);
      return;
    }
    setPendingDelete(null);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('history.title')}</CardTitle>
        <CardDescription>{t('history.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {sessions.map((item) => (
          <div
            key={item.id}
            className={cn(
              'flex items-center gap-2 rounded-lg border p-2 transition-colors',
              item.id === activeSessionId && 'border-primary bg-muted/30',
            )}
          >
            <button
              type="button"
              onClick={() => onSelectSession(item.id)}
              className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2 rounded-md p-1 text-start text-sm transition-colors hover:bg-muted/40"
            >
              <div className="space-y-0.5">
                <div className="font-medium">
                  {item.surahName} ({item.ayahRange})
                </div>
                <div className="text-xs text-muted-foreground">
                  {item.modelLabel ?? 'v_final'} · {item.mode} ·{' '}
                  {new Date(item.createdAt).toLocaleString()}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="secondary">
                  {t('history.green_count', { count: item.greenCount })}
                </Badge>
                <Badge variant="outline">
                  {t('history.flagged_count', {
                    count: item.yellowCount + item.redCount,
                  })}
                </Badge>
                <Badge variant="outline">
                  {t('history.feedback_count', { count: item.feedbackCount })}
                </Badge>
              </div>
            </button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t('history.delete_aria', { surah: item.surahName })}
              disabled={deletingId === item.id}
              onClick={() => {
                setDeleteError(null);
                setPendingDelete(item);
              }}
              className="shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2Icon className="size-4" />
            </Button>
          </div>
        ))}
      </CardContent>

      <Dialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) closeDialog();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('history.delete_dialog_title')}</DialogTitle>
            <DialogDescription>
              {t('history.delete_dialog_description', {
                surah: pendingDelete?.surahName ?? '',
                ayahRange: pendingDelete?.ayahRange ?? '',
              })}
            </DialogDescription>
          </DialogHeader>
          {deleteError ? (
            <p role="alert" className="text-sm text-destructive">
              {deleteError}
            </p>
          ) : null}
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isDeleting}
              onClick={closeDialog}
            >
              {t('history.delete_cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={isDeleting}
              onClick={() => void handleConfirmDelete()}
            >
              {isDeleting ? t('history.deleting') : t('history.delete_confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
