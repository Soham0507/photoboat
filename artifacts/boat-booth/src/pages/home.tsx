import { useEffect } from "react";
import { useGetBoothStats } from "@workspace/api-client-react";
import landingDocument from "@/vendor/boat-booth-light.html?raw";
import "./home.css";

// Audited, local static source from visin14/boat-booth-light (cfccc37).
// Never insert user input or API-provided markup into this template.
const landingStyles = landingDocument.match(/<style>([\s\S]*?)<\/style>/)?.[1]
  ?.replace(/body\{[^}]*\}/, "")
  .replace(/a\{color:/, ".bb a{color:")
  .replace(/a:hover\{color:/, ".bb a:hover{color:");
const landingBody = landingDocument.match(/<body>([\s\S]*?)<\/body>/)?.[1];

if (!landingStyles || !landingBody) {
  throw new Error("The Boat Booth landing-page template is incomplete.");
}

const createPath = `${import.meta.env.BASE_URL}create`;
const connectedBody = landingBody
  .replaceAll('href="#start"', `href="${createPath}"`)
  .replace('href="#top" class="press"', `href="${createPath}" class="press"`);

export default function Home() {
  const { data: stats } = useGetBoothStats();
  const count = stats?.totalCreations;
  const photosToday = typeof count === "number" && Number.isFinite(count)
    ? String(Math.max(0, Math.floor(count)))
    : "0";
  // Only the validated numeric count is interpolated, never arbitrary API text.
  const body = connectedBody.replace(
    'letter-spacing: -0.05em">0</span>',
    `letter-spacing: -0.05em">${photosToday}</span>`,
  )
    .replace("photos today", "photos this session")
    .replace(
      "The album's empty. Be first and you're the cover star.",
      Number(photosToday) > 0
        ? "Your boat-day album is growing. Ready for another scene?"
        : "The album's empty. Be first and you're the cover star.",
    );

  useEffect(() => {
    document.title = "Boat Booth — See Yourself On The Water";
  }, []);

  return (
    <main className="boat-light-landing">
      <style>{landingStyles}</style>
      <a className="landing-skip-link" href="#scenes">Skip to scenes</a>
      <div dangerouslySetInnerHTML={{ __html: body }} />
    </main>
  );
}
