'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type {
  DailyReminder,
  NotificationCheckbox,
} from '@/features/user-profile/schemas/settings';

interface NotificationsProps {
  generalNotifications: NotificationCheckbox[];
  dailyReminder: DailyReminder;
}

export function Notifications({
  generalNotifications,
  dailyReminder,
}: Readonly<NotificationsProps>) {
  const t = useTranslations('settings_page.notifications');

  const [notificationOverrides, setNotificationOverrides] = useState<
    Record<string, boolean>
  >({});
  const [reminderOverrides, setReminderOverrides] = useState<
    Partial<Pick<DailyReminder, 'checked' | 'time'>>
  >({});

  const notifications = generalNotifications.map((notif) => ({
    ...notif,
    checked: notificationOverrides[notif.id] ?? notif.checked,
  }));
  const reminder: DailyReminder = {
    ...dailyReminder,
    ...reminderOverrides,
  };

  const timeOptions = [
    { value: '05:00', label: '5:00 AM' },
    { value: '06:00', label: '6:00 AM' },
    { value: '07:00', label: '7:00 AM' },
    { value: '08:00', label: '8:00 AM' },
    { value: '09:00', label: '9:00 AM' },
    { value: '12:00', label: '12:00 PM' },
    { value: '13:00', label: '1:00 PM' },
    { value: '14:00', label: '2:00 PM' },
    { value: '15:00', label: '3:00 PM' },
    { value: '16:00', label: '4:00 PM' },
    { value: '17:00', label: '5:00 PM' },
    { value: '18:00', label: '6:00 PM' },
    { value: '19:00', label: '7:00 PM' },
    { value: '20:00', label: '8:00 PM' },
    { value: '21:00', label: '9:00 PM' },
  ];

  const handleNotificationChange = (id: string, checked: boolean) => {
    setNotificationOverrides((prev) => ({ ...prev, [id]: checked }));
  };

  const handleReminderChange = (checked: boolean) => {
    setReminderOverrides((prev) => ({ ...prev, checked }));
  };

  const handleTimeChange = (time: string) => {
    setReminderOverrides((prev) => ({ ...prev, time }));
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      {/* General notifications */}
      <div className="flex flex-col gap-3">
        <div className="flex w-full items-center justify-between">
          <h2 className="text-lg font-bold">{t('general.title')}</h2>
          <p className="text-muted-foreground">{t('email')}</p>
        </div>
        <FieldGroup className="gap-3">
          {notifications.map((notification) => (
            <Field key={notification.id} orientation="horizontal">
              <FieldLabel htmlFor={notification.id}>
                {t(notification.labelKey)}
              </FieldLabel>
              <Checkbox
                id={notification.id}
                checked={notification.checked}
                onCheckedChange={(checked) =>
                  handleNotificationChange(notification.id, checked as boolean)
                }
              />
            </Field>
          ))}
        </FieldGroup>
      </div>

      {/* Daily reminders */}
      <div className="flex flex-col gap-3">
        <div className="flex w-full items-center justify-between">
          <h2 className="text-lg font-bold">{t('daily_reminders.title')}</h2>
          <span className="text-muted-foreground">{t('email')}</span>
        </div>
        <FieldGroup className="gap-3">
          <Field orientation="horizontal">
            <FieldLabel htmlFor={reminder.id}>
              {t(reminder.labelKey)}
            </FieldLabel>
            <Checkbox
              id={reminder.id}
              checked={reminder.checked}
              onCheckedChange={(checked) =>
                handleReminderChange(checked as boolean)
              }
            />
          </Field>
          {reminder.checked && (
            <Field>
              <FieldLabel htmlFor="reminder_time" className="sr-only">
                {t('daily_reminders.reminder_time')}
              </FieldLabel>
              <Select value={reminder.time} onValueChange={handleTimeChange}>
                <SelectTrigger id="reminder_time" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {timeOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          )}
        </FieldGroup>
      </div>
    </div>
  );
}
