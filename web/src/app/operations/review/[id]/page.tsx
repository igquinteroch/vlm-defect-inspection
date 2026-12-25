import { ReviewScreen } from "./screen";

export default async function Page({ params }: PageProps<"/operations/review/[id]">) {
  const { id } = await params;
  return <ReviewScreen key={id} id={id} />;
}
