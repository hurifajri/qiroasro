'use client';

import {
  ArrowDownIcon,
  ArrowRightIcon,
  ChevronsUpDown,
  CircleIcon,
  CompassIcon,
  EyeIcon,
  FilterIcon,
  LayoutGridIcon,
  LinkIcon,
  NetworkIcon,
  SplineIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { ButtonGroup } from '@/components/ui/button-group';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

import {
  EDGE_SHAPES,
  type EdgeShape,
  type EdgeStyleOptions,
  HIERARCHY_DIRECTIONS,
  type HierarchyDirection,
  LAYOUT_MODES,
  type LayoutMode,
  PARAM_DIRECTION,
  PARAM_LAYOUT,
  PARAM_LETTER,
  PARAM_SHAPE,
  PARAM_VIEW,
  VIEW_MODES,
  type ViewMode,
} from '../schemas/graph';
import type { Letter } from '../schemas/letter';

const TOGGLE_BUTTON_BASE_CLASS =
  'flex-1 hover:bg-linear-to-r hover:from-amber-500 hover:to-amber-600 hover:text-white';
const TOGGLE_BUTTON_ACTIVE_CLASS =
  'bg-linear-to-r from-amber-500 to-amber-600 text-white';

type FilterTranslator = ReturnType<
  typeof useTranslations<'playground_page.filter'>
>;

type LetterSelectorProps = Readonly<{
  dir: 'ltr' | 'rtl';
  letters: readonly Letter[];
  selectedLetterId: number;
  onSelect: (id: number) => void;
}>;

function LetterSelector({
  dir,
  letters,
  selectedLetterId,
  onSelect,
}: LetterSelectorProps) {
  return (
    <li id="tour-letter-selector">
      <ScrollArea
        dir={dir}
        className="w-full rounded-lg border whitespace-nowrap"
      >
        <div className="flex w-max items-center gap-2 p-4">
          {letters.map((letter) => (
            <Button
              key={letter.id}
              variant="outline"
              size="icon-sm"
              onClick={() => onSelect(letter.id)}
              className={cn(
                'rounded-full',
                selectedLetterId === letter.id
                  ? 'bg-linear-to-r from-amber-500 to-amber-600 text-white hover:text-white'
                  : 'text-muted-foreground',
              )}
            >
              {letter.symbol}
            </Button>
          ))}
        </div>
        <ScrollBar orientation="horizontal" />
      </ScrollArea>
    </li>
  );
}

type LayoutControlsProps = Readonly<{
  dir: 'ltr' | 'rtl';
  layoutMode: LayoutMode;
  hierarchyDirection: HierarchyDirection;
  onLayoutModeChange: (mode: LayoutMode) => void;
  onHierarchyDirectionChange: (direction: HierarchyDirection) => void;
  onParamChange: (name: string, value: string) => void;
  t: FilterTranslator;
}>;

function LayoutControls({
  dir,
  layoutMode,
  hierarchyDirection,
  onLayoutModeChange,
  onHierarchyDirectionChange,
  onParamChange,
  t,
}: LayoutControlsProps) {
  return (
    <>
      <li id="tour-layout-mode" className="flex items-center gap-2">
        <LayoutGridIcon className="size-4 text-muted-foreground" />
        <ButtonGroup dir={dir} className="flex-1">
          {LAYOUT_MODES.map((mode) => (
            <Button
              key={mode}
              variant="outline"
              size="sm"
              onClick={() => {
                onLayoutModeChange(mode);
                onParamChange(PARAM_LAYOUT, mode);
              }}
              className={cn(
                TOGGLE_BUTTON_BASE_CLASS,
                layoutMode === mode
                  ? TOGGLE_BUTTON_ACTIVE_CLASS
                  : 'text-muted-foreground',
              )}
            >
              {mode === 'radial' ? (
                <CircleIcon className="size-4" />
              ) : (
                <NetworkIcon className="size-4" />
              )}
              {t(`layout_mode.${mode}`)}
            </Button>
          ))}
        </ButtonGroup>
      </li>

      {layoutMode === 'hierarchical' && (
        <li id="tour-hierarchy-direction" className="flex items-center gap-2">
          <CompassIcon className="size-4 text-muted-foreground" />
          <ButtonGroup dir={dir} className="flex-1">
            {HIERARCHY_DIRECTIONS.map((direction) => (
              <Button
                key={direction}
                variant="outline"
                size="sm"
                onClick={() => {
                  onHierarchyDirectionChange(direction);
                  onParamChange(PARAM_DIRECTION, direction);
                }}
                className={cn(
                  TOGGLE_BUTTON_BASE_CLASS,
                  hierarchyDirection === direction
                    ? TOGGLE_BUTTON_ACTIVE_CLASS
                    : 'text-muted-foreground',
                )}
              >
                {direction === 'vertical' ? (
                  <ArrowDownIcon className="size-4" />
                ) : (
                  <ArrowRightIcon className="size-4" />
                )}
                {t(`layout_mode.direction.${direction}`)}
              </Button>
            ))}
          </ButtonGroup>
        </li>
      )}
    </>
  );
}

type EdgeControlsProps = Readonly<{
  dir: 'ltr' | 'rtl';
  edgeStyle: EdgeStyleOptions;
  onEdgeStyleChange: (style: Partial<EdgeStyleOptions>) => void;
  onParamChange: (name: string, value: string) => void;
  t: FilterTranslator;
}>;

function EdgeControls({
  dir,
  edgeStyle,
  onEdgeStyleChange,
  onParamChange,
  t,
}: EdgeControlsProps) {
  return (
    <>
      <li id="tour-edge-style" className="flex items-center gap-2">
        <LinkIcon className="size-4 text-muted-foreground" />
        <Button
          dir={dir}
          variant="outline"
          size="sm"
          onClick={() =>
            onEdgeStyleChange({ isFloating: !edgeStyle.isFloating })
          }
          className={cn(
            TOGGLE_BUTTON_BASE_CLASS,
            edgeStyle.isFloating
              ? TOGGLE_BUTTON_ACTIVE_CLASS
              : 'text-muted-foreground',
          )}
        >
          {t('edge.dynamic')}
        </Button>
      </li>

      {!edgeStyle.isFloating && (
        <li id="tour-edge-shape" className="flex items-center gap-2">
          <SplineIcon className="size-4 text-muted-foreground" />
          <Select
            dir={dir}
            value={edgeStyle.shape}
            onValueChange={(value) => {
              onEdgeStyleChange({ shape: value as EdgeShape });
              onParamChange(PARAM_SHAPE, value);
            }}
          >
            <SelectTrigger size="sm" className="flex-1 text-muted-foreground">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {EDGE_SHAPES.map((shape) => (
                <SelectItem key={shape} value={shape}>
                  {t(`edge.shape.${shape}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </li>
      )}
    </>
  );
}

type GraphFilterProps = Readonly<{
  dir: 'ltr' | 'rtl';
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  viewMode: ViewMode;
  layoutMode: LayoutMode;
  hierarchyDirection: HierarchyDirection;
  edgeStyle: EdgeStyleOptions;
  isArticulationVisible: boolean;
  isTraitVisible: boolean;
  letters: readonly Letter[];
  selectedLetterId: number;
  onViewModeChange: (mode: ViewMode) => void;
  onLayoutModeChange: (mode: LayoutMode) => void;
  onHierarchyDirectionChange: (direction: HierarchyDirection) => void;
  onEdgeStyleChange: (style: Partial<EdgeStyleOptions>) => void;
  onArticulationVisibleChange: (isVisible: boolean) => void;
  onTraitVisibleChange: (isVisible: boolean) => void;
  onLetterSelect: (id: number) => void;
  onParamChange: (name: string, value: string) => void;
}>;

export function GraphFilter({
  dir,
  isOpen,
  onOpenChange,
  viewMode,
  layoutMode,
  hierarchyDirection,
  edgeStyle,
  isArticulationVisible,
  isTraitVisible,
  letters,
  selectedLetterId,
  onViewModeChange,
  onLayoutModeChange,
  onHierarchyDirectionChange,
  onEdgeStyleChange,
  onArticulationVisibleChange,
  onTraitVisibleChange,
  onLetterSelect,
  onParamChange,
}: GraphFilterProps) {
  const t = useTranslations('playground_page.filter');

  const visibilityToggles = [
    {
      key: 'articulation',
      isVisible: isArticulationVisible,
      onChange: onArticulationVisibleChange,
    },
    {
      key: 'trait',
      isVisible: isTraitVisible,
      onChange: onTraitVisibleChange,
    },
  ] as const;

  return (
    <Collapsible
      id="tour-graph-filter"
      dir={dir}
      open={isOpen}
      onOpenChange={onOpenChange}
      className="flex w-full flex-col gap-2 rounded-lg border bg-background sm:w-96"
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
        <div className="flex flex-col gap-2">
          <ul className="flex flex-col gap-2">
            {/* View Mode */}
            <li id="tour-view-mode" className="flex items-center gap-2">
              <FilterIcon className="size-4 shrink-0 text-muted-foreground" />
              <ButtonGroup dir={dir} className="flex-1">
                {VIEW_MODES.map((mode) => (
                  <Button
                    key={mode}
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onViewModeChange(mode);
                      if (mode !== 'letter') onLetterSelect(1);
                      onParamChange(PARAM_VIEW, mode);
                    }}
                    className={cn(
                      TOGGLE_BUTTON_BASE_CLASS,
                      viewMode === mode
                        ? TOGGLE_BUTTON_ACTIVE_CLASS
                        : 'text-muted-foreground',
                    )}
                  >
                    {t(`view_mode.${mode}`)}
                  </Button>
                ))}
              </ButtonGroup>
            </li>

            {/* Letter Selector (only visible in letter mode) */}
            {viewMode === 'letter' && (
              <LetterSelector
                dir={dir}
                letters={letters}
                selectedLetterId={selectedLetterId}
                onSelect={(id) => {
                  onLetterSelect(id);
                  onParamChange(PARAM_LETTER, id.toString());
                }}
              />
            )}

            {/* Visibility toggles (hide/unhide articulation & traits) */}
            <li id="tour-visibility-filter" className="flex items-center gap-2">
              <EyeIcon className="size-4 shrink-0 text-muted-foreground" />
              <ButtonGroup dir={dir} className="flex-1">
                {visibilityToggles.map((toggle) => (
                  <Button
                    key={toggle.key}
                    variant="outline"
                    size="sm"
                    aria-pressed={toggle.isVisible}
                    onClick={() => toggle.onChange(!toggle.isVisible)}
                    className={cn(
                      TOGGLE_BUTTON_BASE_CLASS,
                      toggle.isVisible
                        ? TOGGLE_BUTTON_ACTIVE_CLASS
                        : 'text-muted-foreground',
                    )}
                  >
                    {t(`visibility.${toggle.key}`)}
                  </Button>
                ))}
              </ButtonGroup>
            </li>

            <LayoutControls
              dir={dir}
              layoutMode={layoutMode}
              hierarchyDirection={hierarchyDirection}
              onLayoutModeChange={onLayoutModeChange}
              onHierarchyDirectionChange={onHierarchyDirectionChange}
              onParamChange={onParamChange}
              t={t}
            />

            <EdgeControls
              dir={dir}
              edgeStyle={edgeStyle}
              onEdgeStyleChange={onEdgeStyleChange}
              onParamChange={onParamChange}
              t={t}
            />
          </ul>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
