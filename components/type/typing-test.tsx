"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";
import { queueDrill, useStore } from "@/lib/store";
import {
  DAILY_STEPS,
  dailyConfig,
  dailyStatus,
  repairConfig,
} from "@/lib/practice";
import type { Drill, Settings } from "@/lib/types";
import { Badge, Skeleton } from "@/components/ui/bits";
import { Panel } from "@/components/ui/panel";
import { Button } from "@/components/ui/button";
import { LiveHud } from "./live-hud";
import { ModeBar } from "./mode-bar";
import { OnboardingCard } from "./onboarding-card";
import { ResultsPanel } from "./results-panel";
import { TypingSurface } from "./typing-surface";
import { useFocusStage } from "./use-focus-stage";
import { useTypingTest, type TestConfig } from "./use-typing-test";
import { dismissOnboarding } from "@/lib/store";

/** Waits for storage so the first test respects the saved defaults. */
export function TypingTest() {
  const { ready, settings, drills, queuedDrill } = useStore();

  if (!ready) return <TypingSkeleton />;

  const initialConfig: TestConfig = queuedDrill
    ? {
        mode: "drill",
        id: queuedDrill.id ?? "generated",
        name: queuedDrill.name,
        text: queuedDrill.text,
        keys: queuedDrill.keys,
        source: queuedDrill.source ?? (queuedDrill.id ? "test" : "adaptive"),
      }
    : defaultConfig(settings, drills);

  return <TestBody initialConfig={initialConfig} />;
}

function defaultConfig(settings: Settings, drills: Drill[]): TestConfig {
  const { punctuation, numbers } = settings;
  const timed: TestConfig = {
    mode: "time",
    seconds: settings.duration,
    punctuation,
    numbers,
  };
  const first = drills[0];

  switch (settings.defaultMode) {
    case "words":
      return { mode: "words", count: settings.wordCount, punctuation, numbers };
    case "quote":
      return { mode: "quote" };
    case "code":
      return { mode: "code" };
    case "drill":
      return first
        ? { mode: "drill", id: first.id, name: first.name, text: first.text }
        : timed;
    case "time":
    default:
      return timed;
  }
}

function TestBody({ initialConfig }: { initialConfig: TestConfig }) {
  const { settings, drills, onboarded, results } = useStore();
  const [focused, setFocused] = useState(false);
  const [keepFocusStage, setKeepFocusStage] = useState(false);
  const holdFocusStage = useCallback(() => setKeepFocusStage(true), []);

  const {
    phase,
    engine,
    text,
    meta,
    config,
    remaining,
    progress,
    liveWpm,
    liveAccuracy,
    result,
    recorded,
    isPersonalBest,
    attachInput,
    focusInput,
    setConfig,
    restart,
    repeat,
    resume,
  } = useTypingTest(initialConfig, {
    onFocusedRestart: holdFocusStage,
  });

  const restartFromResults = useCallback(() => {
    setKeepFocusStage(true);
    restart();
  }, [restart]);

  const repeatFromResults = useCallback(() => {
    setKeepFocusStage(true);
    repeat();
  }, [repeat]);

  const showOnboarding = !onboarded && results.length === 0;
  const daily = dailyStatus(results);
  const dailyStep = config.daily?.step;
  const startDaily = () => {
    setKeepFocusStage(true);
    setConfig(dailyConfig(results, daily.done ? 1 : daily.nextStep, daily.day));
  };
  const nextDaily = useCallback(() => {
    if (!config.daily) return;
    const next = dailyStatus(results);
    if (next.done) {
      setKeepFocusStage(false);
      setConfig(defaultConfig(settings, drills));
    } else {
      setKeepFocusStage(true);
      setConfig(dailyConfig(results, next.nextStep, next.day));
    }
  }, [config.daily, results, settings, drills, setConfig]);

  // The drill hand-off is consumed once: a later visit starts from the defaults.
  useEffect(() => {
    queueDrill(null);
  }, []);

  // Put the cursor in the typing field straight away. On this page typing is the
  // only thing to do.
  useEffect(() => {
    if (showOnboarding) return;
    focusInput();
  }, [showOnboarding, focusInput]);

  // Shortcuts also work on results while the persistent input is read-only.
  useEffect(() => {
    if (phase !== "finished") return;
    const onKey = (event: KeyboardEvent) => {
      if (
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.shiftKey ||
        event.repeat
      )
        return;
      // Leave normal button/link activation and Shift+Tab navigation available.
      if (
        (event.target as HTMLElement)?.closest(
          "button, a, [role=dialog], [role=combobox]",
        )
      )
        return;
      if (event.key === "Tab" || event.key === "Enter") {
        event.preventDefault();
        if (config.daily) nextDaily();
        else restartFromResults();
      } else if (event.key === "Escape") {
        event.preventDefault();
        repeatFromResults();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, config.daily, nextDaily, repeatFromResults, restartFromResults]);

  const totalWords = useMemo(
    () => (text.trim() ? text.trim().split(/\s+/).length : 0),
    [text],
  );

  const typedWords = useMemo(() => {
    if (engine.cursor === 0) return 0;
    if (engine.cursor >= text.length) return totalWords;
    return Math.min(
      totalWords,
      text.slice(0, engine.cursor).split(" ").length - 1,
    );
  }, [engine.cursor, text, totalWords]);

  const veil: "none" | "focus" | "pause" =
    phase === "paused" ? "pause" : focused ? "none" : "focus";

  const adaptiveKeys = config.mode === "drill" ? config.keys : undefined;
  const finished = phase === "finished" && result !== null;
  const focusStage =
    phase === "running" ||
    phase === "paused" ||
    (phase === "idle" && keepFocusStage);

  // Escape belongs to the focused presentation, not only to the hidden input.
  // Listening on window also lets a paused user leave after focus moved to the nav.
  useEffect(() => {
    if (!focusStage) return;

    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      setKeepFocusStage(false);
      repeat();
    };

    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [focusStage, repeat]);

  useFocusStage(focusStage);

  return (
    <div
      className={cn(
        "flex flex-col gap-5",
        focusStage &&
          "fixed inset-x-0 bottom-0 top-15 z-30 overflow-y-auto bg-canvas px-4 sm:px-6",
      )}
    >
      {showOnboarding && !focusStage ? (
        <OnboardingCard onDismiss={dismissOnboarding} />
      ) : null}

      {!focusStage && !finished && !dailyStep ? (
        <Panel className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-ink">
              Five-minute daily practice
            </h2>
            <p className="mt-1 text-xs text-ink-soft">
              {daily.done
                ? "Today's five rounds are complete."
                : `${daily.completed}/5 rounds done. Warm up, work on recent mistakes, then test again.`}
            </p>
          </div>
          <Button variant="primary" onClick={startDaily} disabled={daily.done}>
            {daily.done
              ? "Done for today"
              : daily.completed
                ? "Continue daily practice"
                : "Start daily practice"}
          </Button>
        </Panel>
      ) : null}

      <div
        className={cn(
          focusStage &&
            "mx-auto flex min-h-full w-full max-w-7xl items-center py-6 sm:py-10",
        )}
      >
        <textarea
          ref={attachInput}
          value=""
          onChange={() => undefined}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          aria-label="Typing test input"
          aria-describedby={finished ? undefined : "typing-target"}
          tabIndex={finished ? -1 : 0}
          readOnly={finished}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          className="sr-only"
        />
        <Panel
          data-focus-typing={focusStage ? "" : undefined}
          className={cn(
            "overflow-hidden",
            focusStage &&
              "w-full overflow-visible border-0 bg-transparent px-5 py-7 shadow-none sm:px-10 sm:py-10 lg:px-12 lg:py-12",
          )}
        >
          {!focusStage && !dailyStep ? (
            <div className="border-b border-line px-4 py-4 sm:px-6">
              <ModeBar
                config={config}
                onConfig={setConfig}
                onRestart={restart}
                drills={drills}
              />
            </div>
          ) : null}

          {dailyStep ? (
            <div
              className={cn(
                "flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm text-ink-soft",
                focusStage && "px-0 pb-6 pt-0 sm:px-0",
              )}
              aria-live="polite"
            >
              <span>
                Daily practice · {dailyStep}/5 · {DAILY_STEPS[dailyStep - 1]}
                {adaptiveKeys?.length
                  ? ` · Focus: ${adaptiveKeys.join(", ")}`
                  : ""}
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setKeepFocusStage(false);
                  setConfig(defaultConfig(settings, drills));
                }}
              >
                Leave session
              </Button>
            </div>
          ) : null}

          {finished ? null : (
            <div
              className={cn(
                "flex flex-col gap-5 px-4 py-5 sm:px-6 sm:py-6",
                focusStage && "gap-8 p-0 sm:gap-10 sm:p-0",
              )}
            >
              <LiveHud
                phase={phase}
                config={config}
                remaining={remaining}
                progress={progress}
                wpm={liveWpm}
                accuracy={liveAccuracy}
                typedWords={typedWords}
                totalWords={totalWords}
                showStats={settings.showLiveStats}
              />

              <div className="relative">
                {/* Visually hidden, but this is the real input: it owns focus and
                    receives every keystroke. */}
                <p id="typing-target" className="sr-only">
                  Type the following text. Press Tab or Enter for fresh text
                  without leaving focus mode, or Escape to reset the test and
                  leave focus mode. Text to type: {text}
                </p>

                <TypingSurface
                  text={text}
                  states={engine.states}
                  cursor={engine.cursor}
                  caret={settings.caret}
                  textSize={settings.textSize}
                  veil={veil}
                  blinking={phase !== "running"}
                  onActivate={resume}
                />
              </div>

              {!focusStage ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-4">
                  {adaptiveKeys?.length ? (
                    <Badge tone="accent">
                      <Sparkles className="size-3" aria-hidden />
                      Targeting{" "}
                      {adaptiveKeys
                        .map((k) => (k === " " ? "space" : k))
                        .join(" ")}
                    </Badge>
                  ) : meta ? (
                    <Badge tone="neutral">{meta}</Badge>
                  ) : null}

                  <p className="text-xs text-ink-faint">
                    {settings.stopOnError
                      ? "Stop on error is on: mistakes must be fixed before you can move on."
                      : "Press space mid-word to skip it. Skipped letters count as misses."}
                  </p>
                </div>
              ) : null}
            </div>
          )}
        </Panel>
      </div>

      {finished && result ? (
        <ResultsPanel
          result={result}
          recorded={recorded}
          isPersonalBest={isPersonalBest}
          onNext={dailyStep ? nextDaily : restartFromResults}
          onRepeat={repeatFromResults}
          nextLabel={
            dailyStep
              ? daily.done
                ? "Finish daily practice"
                : daily.completed >= dailyStep
                  ? "Next round"
                  : "Retry this round"
              : undefined
          }
          onRepair={
            dailyStep
              ? undefined
              : () => {
                  const repair = repairConfig(result);
                  if (repair) {
                    setKeepFocusStage(true);
                    setConfig(repair);
                  }
                }
          }
          dailyComplete={!!dailyStep && daily.done}
        />
      ) : null}
    </div>
  );
}

function TypingSkeleton() {
  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap gap-2 border-b border-line px-4 py-4 sm:px-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="ml-auto h-8 w-8" />
      </div>
      <div className="flex flex-col gap-5 px-4 py-6 sm:px-6">
        <div className="flex justify-between">
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-9 w-40" />
        </div>
        <Skeleton className="h-1 w-full" />
        <div className="flex flex-col gap-3">
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-7 w-11/12" />
          <Skeleton className="h-7 w-3/4" />
        </div>
      </div>
      <span className="sr-only">Loading your saved settings</span>
    </Panel>
  );
}
