'use client';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

type PilotErrorCardProps = Readonly<{
  title: string;
  description: string;
  retryLabel: string;
  onReset: () => void;
}>;

export function PilotErrorCard({
  title,
  description,
  retryLabel,
  onReset,
}: PilotErrorCardProps) {
  return (
    <div className="mx-auto max-w-md p-6">
      <Card>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent />
        <CardFooter>
          <Button
            type="button"
            size="lg"
            onClick={onReset}
            className="min-h-11 w-full"
          >
            {retryLabel}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
