# Make a film in Genesis Studio

Make **A Ruby at Rest**, an eight-second film about a moving machine and a quiet room. A red sphere links the two scenes. The ticking crosses the cut. A low piano note lands as the room appears.

Use the Windows program or run `pnpm studio` from a checkout with the film tools. No model account or imported material is needed. The time display reads minutes, seconds and frames. Here the film runs at 24 frames per second.

## Start with an empty cut

1. On the start page choose **New film**. From an open scene use **File → Start page**.
2. Enter **A Ruby at Rest** as the film title. Choose **Perpetual Machine** as the opening scene.
3. Clear **Start with all camera shots**. Check **Show film guide** and choose **Create film**. Return to the guide from **Help → Film guide**.
4. In **Production** choose **Add scene**. Pick **Calibration** in **Copy a scene**, then confirm. The scene opens in **Picture**. Choose **Film** at the top.

These are independent scene copies. The originals stay in the library. **Picture** shows one scene at its own time. **Film** shows the order in which the audience will see it. **Sound** opens the Mixer for that same cut.

## Cut three shots

Choose **Browse shots** in the empty Sequence. Press **Add** beside the first shot below. With that clip selected, set its fields at the bottom of Sequence. Press Enter after each value. Repeat with the next two shots. If the browser is hidden, choose **+ Shots**.

| Scene | Shot | Frames | Other changes | Start in the film |
| --- | --- | ---: | --- | --- |
| Perpetual Machine | Hero | 48 | Fade in 6 | 00:00:00 |
| Perpetual Machine | Heart | 72 | Leave the starting frame as it is | 00:02:00 |
| Calibration | main | 72 | Hold 6, Dissolve 6, Fade out 6 | 00:04:18 |

The hold adds six frames. The dissolve overlaps six. The film ends after **192 frames**. The first shot fades up from black. **Fade out** belongs to the end of the sequence, so set it after adding the last shot.

Click near the beginning of the third clip. Use **−1** and **+1** to reach **00:04:18**. Choose **Mark**, enter **Rest** and choose **Save moment**. Use **Moments** to find that frame again. With Film preview focused, the arrow keys move one frame, Shift and an arrow move ten, and Home and End take you to the first and last frames.

In **Production**, choose **Keep a take**. Call it **Picture lock**. You can now try a different camera or score and still return to the original cut.

## Write the ending

1. Choose **Sound**. In the track list select **Perpetual Machine · 00:02:00**. Set **Tail** and **Fade out** to **12** each. The sound follows its shot and runs half a second past the end of that shot. The other scene is silent.
2. Move the film playhead to the start. In the Mixer choose **Write music**. Call the track **Still point**, leave **Felt piano** selected and set **Tempo (bpm)** to **120**. Check **Start frame** is **0** and **Length (frames)** is **192**.
3. Keep the four opening notes. Choose **Add note** once per row. Enter the values below for the selected note.

| Beat | Pitch | Beats long | Strength |
| ---: | ---: | ---: | ---: |
| 5 | 57 | 1.5 | 0.57 |
| 7 | 65 | 1 | 0.47 |
| 8.5 | 64 | 0.85 | 0.39 |
| 10.5 | 50 | 2 | 0.61 |

The first beat is numbered 1. At this tempo each beat lasts 12 frames. The low D on beat 10.5 starts on frame 114, right on the gold line for the third shot.

Choose **Play bars** to hear the piano. Choose **Add to film** to save the notes. **Set aside** holds an unfinished phrase only until that window closes. In the Mixer, **Mix and listen** renders the changed tracks. **Listen** plays an existing mix. Listen for the machine receding under the final note. **Save WAV** writes the full soundtrack under `sound/mixes`. **Solo** is for listening only. **Mute** affects the export.

Keep a second take called **Still point**. Close and reopen Studio. Choose the film under **Continue a film**, or find it in **File → Films**.

## Watch and revise

Choose **Film** and **Make preview**. When the film is ready, use **Play film**. The initial source frame helps with framing. The rendered preview shows dissolves, fades and the full soundtrack. After a sound edit Studio can play the new mix against the same pictures.

- **Leave a note.** Pause at the dissolve and choose **Comment here**. Give a time and a reason, such as a late note covering the cut. Return through **Comments** in Production.
- **Change the framing.** Select a clip and choose **Edit camera**. The scene opens at the source frame, with its camera selected. Use **Settings** and **Animation**. Save the scene and return to **Film**. A change to this camera can affect every use of it.
- **Compare two versions.** In Production choose **Compare takes**. Choose the changes you want, give a reason and use **Keep selected**. For a separate production, use **Open as a copy** beside an earlier take. Each film keeps its own cut, sound and decisions.
- **Undo.** Choose **Film** to undo a cut or a mix. In **Picture**, Undo acts on that scene. Look at **Edit** for the name of the change. The sequence saves as you work. Picture edits still need **Save scene**.

## Ask for another cut, if you like

Open **Agent**, choose a provider and check the account and permissions before starting. Keep the settings for importing and generating recordings off for this exercise. Allow film review only if you want to send an excerpt to the selected provider. Review can share up to 12 frames and 10 seconds of sound. Check which inputs actually reached the model. A level reading alone cannot tell an agent how the piano sounds.

Try asking for a quieter second shot with the final note left in place. Have the agent keep a named alternative, make a preview and compare the dissolve before and after the change. Watch its films in the task and decide whether to keep the round. **Pause** gives you a chance to inspect or redirect it. **Stop** ends the run. Review any work left in the round.

## Deliver two things

**For a viewer** choose **Export film** in Sequence. Pick **Screening copy** and set **Width** to **896 pixels** for the small example. Check the planned size, sound and available space, then **Add to queue**. In **Renders** follow the job, pause or resume it, then open the result and choose **Verify film**. Keep the movie and its `.cues.json` together. A verified file can still show an earlier cut.

**For another editor** choose **Save film as a file** in Production. The current cut always goes along. Select the takes you want to include. Include comments and decisions only after checking them for private information. Choose **Review contents**, then **Save the file**. On the other computer use **Bring in a project**. Review the code and open a copy only if you trust the source. The file carries editable work. Rendered frames stay on the original computer.

## If something is missing

- **No film on screen** · Choose **File → Films**, then the film. Use **View** to reopen a closed panel.
- **Editing is blocked** · Save pending scene changes. In Production look under **Files and dependencies** for missing sources. Keep the original file until the copy reopens.
- **Sound stops too early** · Select the correct scene track by its start time. Check **Tail**, **Fade out** and **Mute**. For independent tracks check **Film start**, **Source in** and **Frames**.
- **A render stopped** · Open **Renders** and check its message. Correct the cause and resume the job. A different edit belongs in a new export. Keep the cache until the original has finished.
