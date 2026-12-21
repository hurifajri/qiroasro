import { ReferenceLayoutWrapper } from './_components/reference-layout-wrapper';

export default function ReferenceLayout({
  children,
}: Readonly<React.PropsWithChildren>) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6">
      <ReferenceLayoutWrapper>{children}</ReferenceLayoutWrapper>
    </div>
  );
}
