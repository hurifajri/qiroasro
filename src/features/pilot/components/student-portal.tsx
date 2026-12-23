'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

import type { StudentPortalData } from '../services/student-portal';
import { AudioRecorderCard } from './audio-recorder-card';
import { ConsentGateCard } from './consent-gate-card';
import { InAppBrowserBanner } from './in-app-browser-banner';
import { JoinClassCard } from './join-class-card';
import { StudentPrivacyPanel } from './student-privacy-panel';
import { StudentSubmissionsList } from './student-submissions-list';

type StudentPortalProps = Readonly<{
  data: StudentPortalData;
  initialInviteCode?: string;
}>;

export function StudentPortal({
  data,
  initialInviteCode = '',
}: StudentPortalProps) {
  const t = useTranslations('pilot_classes');
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string>(
    data.assignments[0]?.id ?? '',
  );

  const isConsented = data.hasAdultConfirmation && data.hasTier1Consent;
  const selectedAssignment =
    data.assignments.find((item) => item.id === selectedAssignmentId) ??
    data.assignments[0] ??
    null;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 p-4 pb-12">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
      </div>

      <InAppBrowserBanner />

      {!isConsented ? (
        <ConsentGateCard
          adultCopy={data.consentCopy.adult_confirmation}
          tier1Copy={data.consentCopy.student_tier1_review}
          tier2Copy={data.consentCopy.student_tier2_ai_research}
          initialAdultConfirmed={data.hasAdultConfirmation}
          initialTier1Accepted={data.hasTier1Consent}
          initialTier2OptIn={data.hasTier2Consent}
          isDraftBlockedInProduction={data.isDraftBlockedInProduction}
        />
      ) : (
        <Tabs defaultValue="record" className="w-full">
          <TabsList className="grid min-h-11 w-full grid-cols-3">
            <TabsTrigger value="record" className="min-h-9">
              {t('tabs.record')}
            </TabsTrigger>
            <TabsTrigger value="submissions" className="min-h-9">
              {t('tabs.submissions')}
            </TabsTrigger>
            <TabsTrigger value="privacy" className="min-h-9">
              {t('tabs.privacy')}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="record" className="mt-4 flex flex-col gap-4">
            <JoinClassCard initialInviteCode={initialInviteCode} />

            {data.assignments.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-sm text-muted-foreground">
                  {t('no_assignments')}
                </CardContent>
              </Card>
            ) : (
              <>
                {data.assignments.length > 1 && (
                  <div className="flex flex-wrap gap-2">
                    {data.assignments.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedAssignmentId(item.id)}
                        className={cn(
                          'min-h-11 rounded-lg border px-3 py-2 text-start text-sm transition-colors',
                          item.id === selectedAssignment?.id
                            ? 'border-primary bg-primary/10 font-medium text-primary'
                            : 'bg-card text-muted-foreground hover:bg-muted',
                        )}
                      >
                        {item.title}
                      </button>
                    ))}
                  </div>
                )}

                {selectedAssignment && (
                  <AudioRecorderCard
                    assignment={selectedAssignment}
                    maxAudioBytes={data.maxAudioBytes}
                  />
                )}
              </>
            )}
          </TabsContent>

          <TabsContent value="submissions" className="mt-4">
            <StudentSubmissionsList submissions={data.submissions} />
          </TabsContent>

          <TabsContent value="privacy" className="mt-4">
            <StudentPrivacyPanel
              hasAdultConfirmation={data.hasAdultConfirmation}
              hasTier1Consent={data.hasTier1Consent}
              hasTier2Consent={data.hasTier2Consent}
              tier2Copy={data.consentCopy.student_tier2_ai_research}
            />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
