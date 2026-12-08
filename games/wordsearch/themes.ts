/**
 * 30 themes, original to this project. Every word is 3-10 letters, a-z, family friendly.
 * Rules enforced by themes.test.ts: at least 25 words per theme, no duplicate within a theme, no word
 * inside another word of the same theme (forwards or reversed, so any subset can share a grid), and no
 * blocked word hiding inside any theme word (forwards or reversed).
 */
export interface Theme {
  name: string;
  words: readonly string[];
}

const t = (name: string, words: string): Theme => ({ name, words: words.split(/\s+/).filter(Boolean) });

export const THEMES: readonly Theme[] = [
  t(
    'Under the Sea',
    'whale dolphin octopus seahorse starfish jellyfish lobster shrimp squid otter seal turtle coral kelp reef tide anchor pearl urchin walrus manatee barnacle eel marlin clam oyster narwhal salmon',
  ),
  t(
    'On the Farm',
    'horse cow goat bull chicken duck goose turkey donkey rooster lamb calf foal piglet barn tractor hay silo fence plow meadow pasture harvest orchard scarecrow hen mule stable',
  ),
  t(
    'In the Kitchen',
    'whisk ladle kettle toaster blender oven stove fridge freezer skillet colander grater spatula tongs mixer apron mug plate bowl knife fork cutlery tray sink counter pantry cupboard drawer',
  ),
  t(
    'Weather Watch',
    'rainbow snow sleet hail fog mist storm thunder lightning breeze gale cloud drizzle twister hurricane blizzard frost sunny windy humid monsoon cyclone flurry shower drought thaw icicle forecast climate',
  ),
  t(
    'Outer Space',
    'planet comet galaxy orbit rocket moon asteroid meteor nebula saturn jupiter mars venus mercury neptune eclipse cosmos astronaut shuttle satellite telescope gravity lunar solar crater probe capsule universe quasar pulsar',
  ),
  t(
    'Fruit Bowl',
    'apple banana cherry lemon lime mango melon orange peach pear plum papaya kiwi apricot fig guava lychee nectarine coconut pomelo raspberry cranberry tangerine blueberry mandarin currant date quince',
  ),
  t(
    'Vegetable Patch',
    'carrot potato tomato onion garlic pepper celery lettuce cabbage spinach broccoli corn bean radish turnip parsnip beet leek kale squash pumpkin zucchini asparagus eggplant mushroom ginger okra sprout chard fennel shallot',
  ),
  t(
    'Musical Instruments',
    'piano guitar violin cello flute oboe clarinet trumpet trombone tuba drum harp banjo ukulele saxophone bugle fiddle organ cymbal triangle marimba piccolo harmonica accordion mandolin bagpipes xylophone recorder',
  ),
  t(
    'Birds of a Feather',
    'robin sparrow eagle falcon hawk owl crow raven swan heron crane stork pelican penguin parrot finch swallow wren lark dove pigeon osprey puffin toucan flamingo ostrich cardinal magpie kingfisher starling vulture',
  ),
  t(
    'Game Day',
    'soccer hockey tennis golf rugby cricket baseball basketball boxing archery fencing rowing sailing skiing surfing cycling diving running swimming bowling curling karate judo skating netball lacrosse badminton wrestling polo',
  ),
  t(
    'Box of Crayons',
    'crimson scarlet maroon orange yellow green blue purple violet indigo turquoise magenta cyan teal navy beige ivory amber coral olive lavender silver golden bronze khaki salmon pink lilac mauve ochre umber sienna azure cobalt emerald ruby',
  ),
  t(
    'In the Garden',
    'flower seed soil spade trowel rake hoe shovel compost mulch prune bloom petal stem root leaf hedge lawn shrub bulb greenhouse sprinkler tulip daisy rose lily orchid fern ivy moss trellis pollen nectar',
  ),
  t(
    'Camping Trip',
    'tent campfire lantern backpack flashlight canoe hiking trail forest lake river kayak blanket cooler firewood matches rope map binoculars thermos hammock canteen wildlife mosquito tarp trek summit boots bonfire',
  ),
  t(
    'Back to School',
    'pencil eraser ruler notebook teacher student desk chalk board locker homework lesson recess bell math science history geography reading writing spelling grammar exam quiz grade folder marker scissors glue crayon binder',
  ),
  t(
    'Long Ago',
    'fossil amber mammoth sabertooth raptor dinosaur allosaurus diplodocus iguanodon ankylosaur pterosaur trilobite extinct ancient cretaceous reptile lizard megalodon bones skeleton skull claw fang tusk volcano swamp herbivore carnivore predator nest footprint excavate museum',
  ),
  t(
    'Getting Around',
    'car train tram truck bicycle scooter motorbike subway taxi ferry ship yacht jet helicopter blimp glider balloon sled wagon trolley van submarine hovercraft airplane gondola rickshaw monorail tugboat limo',
  ),
  t(
    'Wardrobe',
    'shirt jacket sweater scarf gloves mittens hat cap boots sandals sneakers socks jeans shorts skirt dress coat vest tie belt apron robe hoodie cardigan overalls leggings tights blouse trousers bonnet poncho sarong',
  ),
  t(
    'Around the House',
    'sofa couch table bed bunk shelf cabinet dresser wardrobe stool bench lamp rug curtain mirror clock cushion pillow blanket mattress ottoman armchair bookcase nightstand hammock futon recliner vase candle',
  ),
  t(
    'Pirate Adventure',
    'anchor treasure parrot dagger plunder barrel galleon pirate captain crew plank map island cannon flag skull doubloon sail mast deck cabin chest gold jewel buccaneer ocean sword shipwreck lagoon bounty',
  ),
  t(
    'Castle and Crown',
    'castle knight dragon king queen princess sword shield armor helmet lance archer banner throne crown tower moat drawbridge dungeon fortress jester wizard squire tournament crossbow catapult feast village peasant blacksmith minstrel herald',
  ),
  t(
    'Bake Sale',
    'flour sugar yeast dough oven whisk batter cookie brownie pastry pie tart scone bagel pretzel cupcake frosting icing sprinkle vanilla cinnamon nutmeg honey raisin almond walnut pecan cocoa crust knead bake recipe bread',
  ),
  t(
    'Bugs and Beetles',
    'beetle mayfly chrysalis moth ladybug dragonfly cricket mosquito wasp hornet flea tick spider termite cicada firefly larva antenna wing sting hive locust mantis aphid gnat weevil earwig',
  ),
  t(
    'Rainforest',
    'jaguar monkey parrot toucan sloth python anaconda gorilla orangutan tiger leopard canopy vine liana orchid bamboo fern tropical humid river waterfall frog gecko chameleon macaw tapir ocelot piranha mangrove banyan lemur',
  ),
  t(
    'Safari',
    'lion elephant giraffe cheetah hippo rhino buffalo gazelle antelope hyena wildebeest meerkat warthog baboon ostrich vulture jackal safari savanna acacia plains herd pride mane horn tusk dust sunset waterhole crocodile mongoose',
  ),
  t(
    'High Mountains',
    'peak summit ridge valley glacier canyon cliff slope boulder avalanche alpine trail cave crag foothill plateau volcano ravine climber rope helmet crampon base camp ice rock stream eagle cabin lodge chalet gorge',
  ),
  t(
    'Party Time',
    'birthday balloon party confetti present candle banner gift ribbon parade fireworks costume pumpkin turkey snowman sleigh reindeer carol stocking ornament wreath tinsel lantern feast picnic greeting joyful cheer toast wedding',
  ),
  t(
    'Cities of the World',
    'paris london tokyo cairo rome berlin madrid lisbon vienna prague athens dublin oslo moscow delhi sydney toronto ottawa vancouver montreal chicago boston denver seattle dallas houston miami havana lima quito nairobi mumbai beijing seoul',
  ),
  t(
    'Shapes and Numbers',
    'circle square triangle rectangle oval pentagon hexagon octagon diamond cube sphere cone cylinder pyramid prism radius diameter sum plus minus divide multiply fraction decimal number equal graph ratio area volume perimeter parallel vertex',
  ),
  t(
    'Once Upon a Time',
    'princess dragon wizard witch fairy goblin giant unicorn mermaid elf troll magic spell wand potion cauldron crown slipper pumpkin beanstalk forest cottage bridge enchanted wolf bear frog kingdom treasure riddle sorcerer gnome pixie castle fable',
  ),
  t(
    'Around Town',
    'street bridge park school market bakery church museum station hospital theatre cinema stadium fountain plaza dock airport hotel office tower tunnel diner corner avenue sidewalk crosswalk alley garage cafe mall pier statue clinic',
  ),
];
