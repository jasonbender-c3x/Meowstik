
import { Switch, Route } from "wouter";
import { TTSProvider } from "@/contexts/tts-context";
import Home from "@/pages/home";
import Debug from "@/pages/debug";
import Workspace from "@/pages/workspace";
import DatabaseExplorer from "@/pages/database-explorer";

import Landing from "@/pages/landing";
import Install from "@/pages/install";
import Docs from "@/pages/docs";
import Collaborate from "@/pages/collaborate";
import AgentSettings from "@/pages/agent-settings";
import Vision from "@/pages/vision";
import Glasses from "@/pages/glasses";
import Watch from "@/pages/watch";
import Live from "@/pages/live";
import Settings from "@/pages/settings";
import Browser from "@/pages/browser";
import TaskQueue from "@/pages/task-queue";
import Schedules from "@/pages/schedules";
import Preview from "@/pages/preview";
import NotFound from "@/pages/not-found";
import MusicGeneration from "@/pages/music-generation";
import MarkdownPlayground from "@/pages/markdown-playground";

import ImageGeneration from "@/pages/image-generation";
import Help from "@/pages/help";
import GoogleServices from "@/pages/google-services";
import ExpressiveSpeech from "@/pages/expressive-speech";
import Evolution from "@/pages/evolution";
import PromptComposer from "@/pages/prompt-composer";

export default function MainLayout() {
  return (
    <TTSProvider>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/chat" component={Home} />
        <Route path="/chat/:id" component={Home} />
        <Route path="/debug" component={Debug} />
        <Route path="/workspace" component={Workspace} />
        <Route path="/database" component={DatabaseExplorer} />

        <Route path="/landing" component={Landing} />
        <Route path="/install" component={Install} />
        <Route path="/docs" component={Docs} />
        <Route path="/docs/:path*" component={Docs} />
        <Route path="/collaborate" component={Collaborate} />
        <Route path="/agent-settings" component={AgentSettings} />
        <Route path="/vision" component={Vision} />
        <Route path="/glasses" component={Glasses} />
        <Route path="/watch" component={Watch} />
        <Route path="/live" component={Live} />
        <Route path="/settings" component={Settings} />
        <Route path="/browser" component={Browser} />
        <Route path="/task-queue" component={TaskQueue} />
        <Route path="/schedules" component={Schedules} />
        <Route path="/preview" component={Preview} />
        <Route path="/music" component={MusicGeneration} />
        <Route path="/markdown" component={MarkdownPlayground} />

        <Route path="/image" component={ImageGeneration} />
        <Route path="/help" component={Help} />
        <Route path="/google" component={GoogleServices} />
        <Route path="/speech" component={ExpressiveSpeech} />
        <Route path="/evolution" component={Evolution} />
        <Route path="/prompt-composer" component={PromptComposer} />
        <Route component={NotFound} />
      </Switch>
    </TTSProvider>
  );
}



