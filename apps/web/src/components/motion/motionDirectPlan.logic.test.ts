import { expect, it } from "vite-plus/test";
import {mediaWindow,musicFramesAtCuts,referenceFramesAtCuts,soundAt} from "./motionDirectPlan";
import {shot} from "./motionReference";
import {wrapTitle} from "./motionDirectTitles";

it("closes skipped shots and rounds only the cumulative references at 30fps",()=>{
 const rows=Array.from({length:100},(_,i)=>shot(i,i+.55));
 rows[8]!.selected=false;
 const cuts=referenceFramesAtCuts(rows);
 expect(cuts).toHaveLength(100);
 expect(cuts[1]).toEqual(17);
 expect(cuts.at(-1)).toEqual(Math.round(99*.55*30));
 expect(referenceFramesAtCuts([shot(0,0.01)])).toEqual([]);
 expect(referenceFramesAtCuts([shot(0,301)])).toEqual([]);
 expect(referenceFramesAtCuts([shot(0,NaN)])).toEqual([]);
 expect(referenceFramesAtCuts([shot(0,1),shot(1,0)])).toEqual([]);
});

it("prioritizes strong music peaks, adapts to the saved pace and leaves silence alone",()=>{
 const beats={durationSeconds:8,hits:[1.8,6.1],soft:[2,4.1,6]};
 expect(musicFramesAtCuts(beats,2)).toEqual([0,54,123,183,240]);
 expect(musicFramesAtCuts(beats,2,"calm")).toEqual([0,123,240]);
 expect(musicFramesAtCuts(beats,2,"fast")).toHaveLength(9);
 expect(musicFramesAtCuts(beats,0)).toEqual([0,240]);
 expect(musicFramesAtCuts({...beats,durationSeconds:NaN},1)).toEqual([]);
 const map={envelope_hz:2,hits:[],soft:[],envelope:{bass:[0,0],rms:[0,0]}};
 expect(soundAt(map,.4)).toEqual({level:0,bass:0,hit:0,tap:0});
 expect(soundAt({...map,hits:[.5],soft:[.9]},.5)).toMatchObject({hit:1,tap:0});
});

it("uses different windows from repeated media and stretches short clips",()=>{
 expect(mediaWindow(8,2,0,1)).toEqual({start:3,speed:1});
 expect(mediaWindow(8,2,0,3)).toEqual({start:0,speed:1});
 expect(mediaWindow(8,2,2,3)).toEqual({start:6,speed:1});
 expect(mediaWindow(.5,2,0,1)).toEqual({start:0,speed:.25});
});

it("keeps punctuation with the preceding text and does not split a word",()=>{
 expect(wrapTitle("月球，月相",line=>line.length<=2)).toEqual(["月球，","月相"]);
 expect(wrapTitle("Sun and Moon",line=>line.length<=7)).toEqual(["Sun and","Moon"]);
});
