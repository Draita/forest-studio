# "I asked Opus 5.5 to build a forest." (Gregory, 2 Nov 2026)
https://www.youtube.com/watch?v=lcpTj2jWbK8 (4:12, auto-generated captions)

0:00 This forest has half a million trees and every leaf is real geometry.
0:05 Now if you've been following my work, I've been experimenting with this idea for quite some time.
0:09 In earlier versions of Claude, I started with a WebGPU prototype just to see if I could create something kind of like what Nanite's doing,
0:18 where they actually use voxels to represent all these millions and millions of leaves.
0:23 Recently, I've been seeing some of the things people were doing with Opus 5.5, and I decided to throw this same prompt at it.
0:30 It literally one-shot this. I mean literally.
0:34 The only thing that I asked it to do is fix a little shadow bug, but basically I came back 40 minutes later and it had created
0:42 not just a tree simulator, but an entire forest that I could move around in and it had things like
0:49 atmospheric effects that I didn't even ask for.
0:53 I think that's one of the most impressive things to me about this model is that you can be pretty vague in what you're asking for, and then it will just take that and run with it.
1:02 And so I've been iterating on this since that initial one prompt and I've done a lot of back and forth, at this stage it's got
1:09 things like gamepad support, which is really fun because now you can actually fly around and find cool vantage
1:16 points way easier than using the WASD controls on the keyboard.
1:21 I wanted to take advantage of the M4 chip's real capability.
1:26 So I've got this Mac Studio, and one of the cool things about the M4 chip is that it supports ray tracing.
1:32 But this was a cool opportunity to see how much you can actually do on one of these chips. And it's pretty neat. So now we've got real-time reflections.
1:41 When you crank up the rain and you get this cool puddle effect where water builds up, Opus even just went ahead and put like
1:48 little drops on the leaves and all those kind of effects.
1:52 Then I just kept asking, what do you think we should do next? Just to see where it would take it.
1:57 And it would add things like procedural sounds, and how there's birds, and as you walk around, leaves crunch underfoot.
2:04 You can even adjust the seasons and see what a landscape looks like in fall with the leaves falling in or winter when everything gets covered in snow.
2:13 It's pretty interesting from a technical perspective, because again, this isn't using the traditional GPU pipeline of just rendering triangles.
2:21 The reason is that GPUs typically render triangles, but that pipeline isn't very efficient for when you have to render this
2:30 many objects, and particularly things like leaves where you can see through them, there's translucency, things like transparency sorting alone become a huge bottleneck.
2:40 This is creating a software rasterizer that runs on the GPU, and so it's able to handle half a million trees, tons of leaves,
2:50 things that would be like a trillion polygons if you were actually render this a traditional way, which would be impossible and you would melt your GPU, or maybe just give up.
3:00 But this allows you to create forest scale simulations.
3:04 One of the things that it's done more recently was actually simulating a forest over time, so that you could see how
3:11 progression happens where some trees fall, and then other trees take their place.
3:17 Fable was the first where I felt like, oh my God, this thing codes basically as well as I do. It thinks very much like a real person.
3:26 Opus 5.5, though.
3:28 It's pretty nuts, because not only is it capable of creating an entire architecture the way that I would do it myself, but it's very fast too.
3:39 It's shockingly fast.
3:40 A lot of these turns with the model come back in 10 minutes, 20 minutes for an ambitious feature. So I'm excited to keep iterating on this.
3:50 Crazy thing is this entire thing is a couple of megabytes.
3:53 I think it's like three megabytes of code, and then it generates gigabytes of assets on the fly. Which is pretty neat.
4:00 So it's really like a whole world in a little tiny seed.
4:03 This is the kind of project I really want to explore on this channel for people who are interested in seeing what these tools can do. Comment, like if you want to see more.
4:11 Thanks. Bye.
