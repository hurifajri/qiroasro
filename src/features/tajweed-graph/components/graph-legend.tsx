import { ChevronsUpDown, CircleQuestionMarkIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { LETTER_TAFKHIM_GRADIENT } from '@/components/graph/tajweed-node-constants';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

type GraphLegendProps = Readonly<{
  dir: 'ltr' | 'rtl';
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  isArticulationVisible: boolean;
  isTraitVisible: boolean;
}>;

type LegendId =
  | 'articulationMuhaqqaq'
  | 'articulationMuqaddar'
  | 'traitLazimah'
  | 'traitAridhah';

interface LegendItem {
  id: string;
  label: string;
  color: string;
  hasInfo?: boolean;
}

export function GraphLegend({
  dir,
  isOpen,
  onOpenChange,
  isArticulationVisible,
  isTraitVisible,
}: GraphLegendProps) {
  const t = useTranslations('playground_page.legend');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedLegendId, setSelectedLegendId] = useState<LegendId | null>(
    null,
  );

  const articulationLegends: LegendItem[] = [
    {
      id: 'articulationArea',
      label: t('articulation_area'),
      color: 'from-node-articulation to-node-articulation-dark',
    },
    {
      id: 'articulationMuhaqqaq',
      label: t('articulation_muhaqqaq'),
      color: 'border-2 border-node-articulation/50 bg-node-articulation/20',
      hasInfo: true,
    },
    {
      id: 'articulationMuqaddar',
      label: t('articulation_muqaddar'),
      color:
        'border-2 border-dashed border-node-articulation/50 bg-node-articulation/20',
      hasInfo: true,
    },
  ];

  const traitLegends: LegendItem[] = [
    {
      id: 'traitGroup',
      label: t('trait_group'),
      color: 'from-node-trait to-node-trait-dark',
    },
    {
      id: 'traitLazimah',
      label: t('trait_lazimah'),
      color: 'border-2 border-node-trait/50 bg-node-trait/20',
      hasInfo: true,
    },
    {
      id: 'traitAridhah',
      label: t('trait_aridhah'),
      color: 'border-2 border-dashed border-node-trait/50 bg-node-trait/20',
      hasInfo: true,
    },
  ];

  const letterLegends: LegendItem[] = [
    {
      id: 'letterTafkhim',
      label: t('letter_tafkhim'),
      color: LETTER_TAFKHIM_GRADIENT.always_tafkhim,
    },
    {
      id: 'letterConditional',
      label: t('letter_conditional'),
      color: LETTER_TAFKHIM_GRADIENT.conditional,
    },
    {
      id: 'letterTarqiq',
      label: t('letter_tarqiq'),
      color: LETTER_TAFKHIM_GRADIENT.always_tarqiq,
    },
  ];

  const legends = [
    ...(isArticulationVisible ? articulationLegends : []),
    ...(isTraitVisible ? traitLegends : []),
    ...letterLegends,
  ];

  const legendInfo: Record<LegendId, { title: string; description: string }> = {
    articulationMuhaqqaq: {
      title: t('articulation_muhaqqaq'),
      description: t('articulation_muhaqqaq_description'),
    },
    articulationMuqaddar: {
      title: t('articulation_muqaddar'),
      description: t('articulation_muqaddar_description'),
    },
    traitLazimah: {
      title: t('trait_lazimah'),
      description: t('trait_lazimah_description'),
    },
    traitAridhah: {
      title: t('trait_aridhah'),
      description: t('trait_aridhah_description'),
    },
  };

  return (
    <>
      <Collapsible
        id="tour-graph-legend"
        dir={dir}
        open={isOpen}
        onOpenChange={onOpenChange}
        className="flex w-48 flex-col gap-2 rounded-lg border bg-background"
      >
        <CollapsibleTrigger
          className={cn(
            'flex items-center justify-between gap-2 p-2 text-left text-xs font-semibold text-muted-foreground',
            isOpen ? 'border-b' : '',
          )}
        >
          {t('title')}
          <ChevronsUpDown className="size-4" />
        </CollapsibleTrigger>
        <CollapsibleContent className="p-2 pt-0">
          <ul className="flex flex-col gap-2">
            {legends.map((legend, index) => (
              <li className="flex items-center gap-2" key={legend.id}>
                <div
                  className={cn(
                    'size-4 rounded-full bg-linear-to-br',
                    legend.color,
                  )}
                />
                <span className="flex flex-1 items-center justify-between text-xs text-muted-foreground">
                  {legend.label}
                  {legend.hasInfo && (
                    <CircleQuestionMarkIcon
                      id={
                        index === legends.findIndex((l) => l.hasInfo)
                          ? 'tour-legend-detail'
                          : undefined
                      }
                      onClick={() => {
                        setSelectedLegendId(legend.id as LegendId);
                        setIsDialogOpen(true);
                      }}
                      className="size-4 shrink-0 cursor-pointer text-muted-foreground"
                    />
                  )}
                </span>
              </li>
            ))}
          </ul>
        </CollapsibleContent>
      </Collapsible>

      {isDialogOpen && selectedLegendId && (
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogContent>
            <DialogHeader className="-mx-4 flex flex-row items-center gap-2 border-b px-4 pb-2">
              <CircleQuestionMarkIcon className="text-muted-foreground" />
              <DialogTitle>{legendInfo[selectedLegendId].title}</DialogTitle>
              <DialogDescription className="sr-only">
                {legendInfo[selectedLegendId].description}
              </DialogDescription>
            </DialogHeader>
            <p>{legendInfo[selectedLegendId].description}</p>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
