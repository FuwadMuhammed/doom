import CreditPlacard from "@/components/CreditPlacard";
import DotCursor from "@/components/DotCursor";
import Hero from "@/components/Hero";
import styles from "./page.module.css";

export default function Page() {
  return (
    <main className={styles.main}>
      <Hero />
      <CreditPlacard />
      <DotCursor />
    </main>
  );
}
