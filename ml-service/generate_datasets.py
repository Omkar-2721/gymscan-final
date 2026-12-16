"""
Dataset generator for GymScan ML Service:
1. /ml-service/data/ingredients.csv (>= 240 labeled supplement ingredients)
   NOTE: The 'banned_wada' class is modeled on public WADA Prohibited List
   categories (S1 Anabolic Agents, S4 Hormone Modulators, S5 Diuretics,
   S6 Stimulants). This list is informational and MUST be re-checked against
   the official current WADA Prohibited List before athletic competition.
2. /ml-service/data/spiking.csv (600 synthetic amino-spiking scenarios)
3. /ml-service/data/scores.csv (800 synthetic purity/health score rows)
   NOTE: Score labels are generated from domain-expert rules plus realistic
   Gaussian noise and should be replaced with real lab-tested assay data later.
"""

import csv
from pathlib import Path
import numpy as np
import pandas as pd

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)


def build_ingredients_dataset() -> Path:
    """
    Build >= 240 labeled ingredient rows covering beneficial, neutral,
    harmful, and banned_wada supplement compounds, including common synonyms
    and E-numbers.
    """
    rows = [
        # --- BENEFICIAL (Protein sources, clean ergogenics, natural sweeteners, enzymes) ---
        ("whey protein isolate", "beneficial", "Ultra-filtered intact dairy protein (>90% purity)"),
        ("cross flow microfiltered whey protein isolate", "beneficial", "Cold-processed intact whey isolate preserving microfractions"),
        ("hydrolyzed whey protein isolate", "beneficial", "Pre-digested rapid-absorbing intact whey protein"),
        ("whey protein hydrolysate", "beneficial", "Bioavailable enzymatically hydrolyzed whey protein"),
        ("whey protein concentrate", "beneficial", "Complete intact milk-derived protein source"),
        ("grass fed whey protein concentrate", "beneficial", "Minimally processed intact whey protein"),
        ("micellar casein", "beneficial", "Slow-digesting complete milk protein"),
        ("milk protein isolate", "beneficial", "Complete casein and whey intact dairy protein"),
        ("milk protein concentrate", "beneficial", "Intact milk protein blend"),
        ("calcium caseinate", "beneficial", "Intact slow-release casein protein"),
        ("pea protein isolate", "beneficial", "Clean plant-based complete amino protein"),
        ("organic pea protein", "beneficial", "Allergen-friendly plant protein source"),
        ("brown rice protein isolate", "beneficial", "Complementary plant protein source"),
        ("hemp protein powder", "beneficial", "Whole-food plant protein with omega fats"),
        ("soy protein isolate", "beneficial", "Complete plant protein isolate"),
        ("egg white protein", "beneficial", "Lactose-free complete albumin protein"),
        ("egg albumin", "beneficial", "High biological value intact egg protein"),
        ("whey protein crisps", "beneficial", "High-protein crunchy matrix for bars"),
        ("creapure creatine monohydrate", "beneficial", "99.9% lab-tested micronized creatine monohydrate"),
        ("micronized creatine monohydrate", "beneficial", "Clinically proven strength and ATP ergogenic"),
        ("creatine monohydrate", "beneficial", "Gold-standard strength and power supplement"),
        ("l-leucine", "beneficial", "Primary mTOR-activating essential branched-chain amino acid"),
        ("fermented l-leucine", "beneficial", "Clean plant-fermented essential BCAA"),
        ("l-isoleucine", "beneficial", "Essential branched-chain amino acid"),
        ("l-valine", "beneficial", "Essential branched-chain amino acid"),
        ("instantized bcaa 2:1:1", "beneficial", "Branched-chain amino acid recovery blend"),
        ("essential amino acids", "beneficial", "Complete EAA profile supporting protein synthesis"),
        ("l-citrulline", "beneficial", "Clinically dosed nitric oxide pump precursor"),
        ("l-citrulline malate", "beneficial", "Clean vasodilator and endurance enhancer"),
        ("betaine anhydrous", "beneficial", "Cellular osmolyte supporting power output"),
        ("acetyl l-carnitine", "beneficial", "Mitochondrial fatty-acid transport amino derivative"),
        ("l-carnitine l-tartrate", "beneficial", "Recovery and androgen receptor support compound"),
        ("ashwagandha root extract", "beneficial", "Clinically studied adaptogen for recovery"),
        ("ksm-66 ashwagandha", "beneficial", "Standardized full-spectrum ashwagandha extract"),
        ("rhodiola rosea extract", "beneficial", "Adaptogen supporting fatigue resistance"),
        ("l-theanine", "beneficial", "Calm focus amino acid pairing cleanly with caffeine"),
        ("electrolyte blend", "beneficial", "Hydration minerals supporting muscle contraction"),
        ("pink himalayan salt", "beneficial", "Natural trace mineral electrolyte"),
        ("magnesium glycinate", "beneficial", "Highly bioavailable magnesium chelate"),
        ("magnesium citrate", "beneficial", "Bioavailable electrolyte supporting muscle recovery"),
        ("zinc picolinate", "beneficial", "Essential recovery and immune trace mineral"),
        ("vitamin d3", "beneficial", "Essential hormone and bone support vitamin"),
        ("vitamin b6 pyridoxine", "beneficial", "Supports amino acid metabolism"),
        ("vitamin b12 methylcobalamin", "beneficial", "Bioavailable energy metabolism vitamin"),
        ("digestive enzyme blend", "beneficial", "Enhances protein digestion and reduces bloating"),
        ("bromelain", "beneficial", "Natural pineapple proteolytic digestive enzyme"),
        ("papain", "beneficial", "Natural papaya enzyme aiding protein breakdown"),
        ("lactase enzyme", "beneficial", "Helps digest trace lactose in dairy proteins"),
        ("digezyme", "beneficial", "Multi-enzyme digestive complex"),
        ("probiotic bacillus coagulans", "beneficial", "Gut-friendly spore-forming probiotic"),
        ("chicory root fiber", "beneficial", "Clean prebiotic dietary fiber"),
        ("inulin fiber", "beneficial", "Prebiotic soluble fiber supporting gut flora"),
        ("soluble tapioca fiber", "beneficial", "Clean low-glycemic prebiotic binding fiber"),
        ("organic stevia leaf extract", "beneficial", "Zero-calorie natural plant sweetener"),
        ("stevia leaf extract", "beneficial", "Natural plant-derived zero-sugar sweetener"),
        ("steviol glycosides", "beneficial", "Clean plant extract sweetener (E960)"),
        ("monk fruit extract", "beneficial", "Natural zero-glycemic fruit sweetener"),
        ("luo han guo extract", "beneficial", "Clean monk fruit natural sweetener"),
        ("erythritol", "beneficial", "Low-GI gut-gentle natural sugar alcohol"),
        ("allulose", "beneficial", "Rare low-calorie sugar with minimal blood glucose impact"),
        ("sunflower lecithin", "beneficial", "Clean hexane-free instantizing emulsifier"),
        ("organic sunflower lecithin", "beneficial", "Non-GMO clean powder emulsifier"),
        ("roasted peanuts", "beneficial", "Whole-food protein and monounsaturated fat source"),
        ("roasted almonds", "beneficial", "Nutrient-dense whole nut protein and healthy fats"),
        ("almond butter", "beneficial", "Clean whole-food nut butter base"),
        ("raw cacao powder", "beneficial", "Antioxidant-rich unrefined cocoa flavoring"),
        ("cocoa butter", "beneficial", "Clean natural lipid for protein bars"),
        ("chia seeds", "beneficial", "Omega-3 and fiber-rich whole seed"),
        ("flaxseed powder", "beneficial", "Plant omega-3 and soluble fiber source"),
        ("rolled oats", "beneficial", "Whole-grain complex carbohydrate source"),
        ("medium chain triglycerides", "beneficial", "Clean fast-oxidizing coconut lipid"),
        ("mct oil powder", "beneficial", "Clean coconut-derived energy lipid"),
        ("omega 3 fish oil", "beneficial", "Anti-inflammatory EPA/DHA essential fatty acids"),
        ("coenzyme q10", "beneficial", "Cellular mitochondrial energy cofactor"),
        ("alpha lipoic acid", "beneficial", "Clean metabolic antioxidant"),
        ("bioperine black pepper extract", "beneficial", "Natural nutrient absorption enhancer"),
        ("coconut water powder", "beneficial", "Natural potassium hydration base"),
        ("tart cherry extract", "beneficial", "Polyphenol recovery support extract"),
        ("whey protein isolate 90%", "beneficial", "High-purity 90% cross-flow isolated whey protein"),
        ("whey protein isolate (milk)", "beneficial", "Clean intact dairy protein isolate"),
        ("hydrolyzed whey peptides", "beneficial", "Fast-absorbing enzymatically hydrolyzed whey fractions"),
        ("whey protein concentrate 80%", "beneficial", "Standard 80% intact whey concentrate"),
        ("milk protein isolate (mpi)", "beneficial", "Complete native whey and casein isolate"),
        ("fermented pea protein isolate", "beneficial", "Clean fermented plant protein isolate"),
        ("mung bean protein isolate", "beneficial", "Hypoallergenic plant-based complete protein"),
        ("watermelon seed protein", "beneficial", "Plant seed protein source"),
        ("creatine hcl", "beneficial", "Acid-buffered soluble creatine hydrochloride"),
        ("creapure (creatine monohydrate)", "beneficial", "German-grade 99.99% pure creatine monohydrate"),
        ("carnosyn beta-alanine", "beneficial", "Patented intracellular carnosine buffer"),
        ("beta-alanine", "beneficial", "Intracellular muscle acidity buffer supporting endurance"),
        ("nitrosigine", "beneficial", "Bonded arginine silicate nitric oxide booster"),
        ("agmatine sulfate", "beneficial", "Nitric oxide synthase modulator"),
        ("astragin", "beneficial", "Panax notoginseng & astragalus absorption complex"),
        ("l-ornithine", "beneficial", "Urea-cycle ammonia clearance amino acid"),
        ("electrolytes (sodium, potassium, magnesium)", "beneficial", "Essential hydration mineral blend"),
        ("potassium citrate", "beneficial", "Clean bioavailable potassium electrolyte"),
        ("magnesium bisglycinate", "beneficial", "Chelated calm recovery magnesium"),
        ("zinc bisglycinate", "beneficial", "Chelated recovery mineral"),
        ("vitamin c (ascorbic acid)", "beneficial", "Antioxidant immune vitamin"),
        ("vitamin e (d-alpha tocopherol)", "beneficial", "Natural fat-soluble antioxidant"),
        ("folate (l-methylfolate)", "beneficial", "Bioactive methylated B9 vitamin"),
        ("niacinamide (vitamin b3)", "beneficial", "NAD+ precursor metabolic vitamin"),
        ("pantothenic acid (vitamin b5)", "beneficial", "Coenzyme A energy vitamin"),
        ("pyridoxal 5-phosphate", "beneficial", "Active coenzyme form of vitamin B6"),
        ("protease enzyme", "beneficial", "Protein-hydrolyzing digestive enzyme"),
        ("amylase enzyme", "beneficial", "Carbohydrate digestive enzyme"),
        ("lipase enzyme", "beneficial", "Lipid digestive enzyme"),
        ("cellulase enzyme", "beneficial", "Plant fiber digestive enzyme"),
        ("fructooligosaccharides (fos)", "beneficial", "Prebiotic gut fiber"),
        ("steviol glycosides (ins 960)", "beneficial", "Natural stevia plant sweetener"),
        ("e960", "beneficial", "Steviol glycosides natural sweetener"),
        ("ins 960", "beneficial", "Steviol glycosides natural sweetener"),
        ("sunflower lecithin (e322)", "beneficial", "Non-GMO hexane-free powder emulsifier"),
        ("organic cocoa powder", "beneficial", "Clean unalkalized cacao flavoring"),
        ("dutch processed cocoa", "beneficial", "Standard dark chocolate flavoring"),
        ("coconut milk powder", "beneficial", "Clean plant lipid creaminess carrier"),
        ("safflower oil powder", "beneficial", "Plant oil source"),
        ("lion's mane mushroom extract", "beneficial", "Nootropic cognitive support extract"),
        ("bacopa monnieri extract", "beneficial", "Standardized memory & focus herb"),
        ("phosphatidylserine", "beneficial", "Cortisol and focus phospholipid"),
        ("rhodiola extract", "beneficial", "Adaptogen supporting mental endurance"),
        ("curcumin extract", "beneficial", "Bioavailable anti-inflammatory turmeric extract"),
        ("coq10 ubiquinone", "beneficial", "Mitochondrial ATP electron transport cofactor"),
        ("hyaluronic acid", "beneficial", "Joint hydration glycosaminoglycan"),
        ("glucosamine sulfate", "beneficial", "Cartilage structural amino sugar"),
        ("chondroitin sulfate", "beneficial", "Joint cushioning proteoglycan"),
        ("msm (methylsulfonylmethane)", "beneficial", "Organic sulfur joint support compound"),
        ("spirulina powder", "beneficial", "Nutrient-dense blue-green microalgae"),
        ("chlorella powder", "beneficial", "Chlorophyll-rich green superfood algae"),
        ("matcha green tea powder", "beneficial", "Natural catechin & L-theanine energy source"),

        # --- NEUTRAL (Standard culinary thickeners, flavors, minerals, processing aids) ---
        ("water", "neutral", "Standard hydration base"),
        ("carbonated water", "neutral", "Standard beverage base"),
        ("cocoa powder", "neutral", "Standard chocolate flavoring ingredient"),
        ("alkalized cocoa powder", "neutral", "Dutch-processed cocoa flavoring"),
        ("natural flavors", "neutral", "Standard food flavoring compounds"),
        ("natural and artificial flavors", "neutral", "Common commercial flavor blend"),
        ("natural vanilla flavor", "neutral", "Standard vanilla flavoring"),
        ("sea salt", "neutral", "Standard flavor enhancer and sodium electrolyte"),
        ("salt", "neutral", "Common mineral seasoning"),
        ("sodium chloride", "neutral", "Standard electrolyte salt"),
        ("potassium chloride", "neutral", "Standard mineral salt"),
        ("citric acid", "neutral", "Standard food acidulant and pH stabilizer"),
        ("malic acid", "neutral", "Common sour fruit acidulant"),
        ("tartaric acid", "neutral", "Standard food acidity regulator"),
        ("xanthan gum", "neutral", "Common soluble thickening stabilizer"),
        ("guar gum", "neutral", "Plant-derived viscosity thickener"),
        ("cellulose gum", "neutral", "Standard texture stabilizer"),
        ("carboxymethyl cellulose", "neutral", "Common suspension thickener"),
        ("acacia gum", "neutral", "Natural plant gum binder"),
        ("soy lecithin", "neutral", "Common dairy/powder instantizing emulsifier"),
        ("sunflower oil", "neutral", "Standard culinary vegetable oil"),
        ("canola oil", "neutral", "Neutral vegetable oil carrier"),
        ("oat flour", "neutral", "Standard cereal flour base"),
        ("rice flour", "neutral", "Common gluten-free carbohydrate base"),
        ("whole wheat flour", "neutral", "Standard grain baking flour"),
        ("skim milk powder", "neutral", "Standard dairy solids base"),
        ("nonfat dry milk", "neutral", "Dairy milk solids carrier"),
        ("buttermilk powder", "neutral", "Cultured dairy flavoring base"),
        ("vegetable glycerin", "neutral", "Standard moisture humectant in protein bars"),
        ("glycerin", "neutral", "Bar moisture-retaining humectant"),
        ("silicon dioxide", "neutral", "Standard anti-caking flow agent"),
        ("calcium silicate", "neutral", "Common anti-caking powder agent"),
        ("tricalcium phosphate", "neutral", "Anti-caking mineral flow agent"),
        ("magnesium stearate", "neutral", "Standard capsule tableting flow agent"),
        ("microcrystalline cellulose", "neutral", "Inert plant fiber capsule filler"),
        ("hypromellose", "neutral", "Vegetarian capsule shell"),
        ("gelatin", "neutral", "Standard capsule or gummy gelling protein"),
        ("pectin", "neutral", "Fruit-derived gelling fiber"),
        ("beeswax", "neutral", "Natural glazing agent"),
        ("calcium carbonate", "neutral", "Standard mineral calcium carrier"),
        ("ascorbic acid", "neutral", "Vitamin C antioxidant preservative"),
        ("mixed tocopherols", "neutral", "Vitamin E natural fat stabilizer"),
        ("rosemary extract", "neutral", "Natural botanical lipid preservative"),
        ("beta carotene", "neutral", "Natural orange-yellow colorant"),
        ("beetroot juice powder", "neutral", "Natural plant colorant"),
        ("turmeric extract", "neutral", "Natural yellow colorant"),
        ("cinnamon powder", "neutral", "Common culinary spice"),
        ("instant coffee powder", "neutral", "Natural coffee flavor and mild caffeine"),
        ("caffeine anhydrous", "neutral", "Standard concentrated stimulant (moderate dose)"),
        ("green tea leaf extract", "neutral", "Standard polyphenol and mild caffeine extract"),
        ("milk chocolate coating", "neutral", "Standard confectionery bar coating"),
        ("dark chocolate chips", "neutral", "Standard cocoa confectionery inclusion"),
        ("whey permeate", "neutral", "Dairy mineral lactose byproduct"),
        ("modified tapioca starch", "neutral", "Processed starch binder"),
        ("baking soda", "neutral", "Standard leavening sodium bicarbonate"),
        ("potassium bicarbonate", "neutral", "Standard buffering mineral salt"),
        ("dicalcium phosphate", "neutral", "Mineral acidity regulator"),
        ("natural caramel flavor", "neutral", "Standard flavor compound"),
        ("rice crispies", "neutral", "Puffed rice texture inclusion"),
        ("corn starch", "neutral", "Standard culinary thickener"),
        ("soy lecithin (ins 322)", "neutral", "Common soy-derived instantizing emulsifier"),
        ("e322", "neutral", "Lecithin emulsifier"),
        ("ins 322", "neutral", "Lecithin emulsifier"),
        ("xanthan gum (ins 415)", "neutral", "Common soluble stabilizer"),
        ("e415", "neutral", "Xanthan gum thickener"),
        ("ins 415", "neutral", "Xanthan gum thickener"),
        ("guar gum (e412)", "neutral", "Plant-based thickening fiber"),
        ("e412", "neutral", "Guar gum stabilizer"),
        ("e466", "neutral", "Sodium carboxymethyl cellulose stabilizer"),
        ("sodium carboxymethyl cellulose", "neutral", "Common suspension thickener"),
        ("citric acid (ins 330)", "neutral", "Standard food acidulant"),
        ("e330", "neutral", "Citric acid acidity regulator"),
        ("ins 330", "neutral", "Citric acid acidity regulator"),
        ("silicon dioxide (e551)", "neutral", "Standard anti-caking flow agent"),
        ("e551", "neutral", "Silicon dioxide anti-caking agent"),
        ("ins 551", "neutral", "Silicon dioxide anti-caking agent"),
        ("calcium silicate (e552)", "neutral", "Anti-caking powder agent"),
        ("sodium bicarbonate", "neutral", "Buffering mineral salt"),
        ("sodium citrate", "neutral", "Electrolyte acidity buffer"),
        ("dipotassium phosphate", "neutral", "Mineral acidity buffer"),
        ("disodium phosphate", "neutral", "Mineral buffering agent"),
        ("nature identical flavouring substances", "neutral", "Standard commercial food flavor"),
        ("natural and nature identical flavors", "neutral", "Standard commercial food flavor"),
        ("permitted natural flavors", "neutral", "Standard food flavoring"),
        ("common salt", "neutral", "Standard sodium chloride seasoning"),
        ("iodized salt", "neutral", "Standard dietary salt"),
        ("edible common salt", "neutral", "Standard mineral salt"),
        ("skimmed milk solids", "neutral", "Dairy solids carrier"),
        ("milk solids", "neutral", "Standard dairy carrier"),
        ("coffee chicory extract", "neutral", "Natural coffee flavor base"),
        ("caramel flavor", "neutral", "Standard flavor compound"),
        ("chocolate flavor", "neutral", "Standard cocoa flavoring"),
        ("vanilla extract", "neutral", "Standard botanical vanilla flavor"),
        ("strawberry powder", "neutral", "Natural fruit flavoring powder"),
        ("mango fruit powder", "neutral", "Natural fruit flavoring powder"),
        ("beetroot powder", "neutral", "Natural plant red colorant"),
        ("annatto extract", "neutral", "Natural orange botanical color"),
        ("chlorophyllin", "neutral", "Natural green plant pigment"),
        ("microcrystalline cellulose (e460)", "neutral", "Plant fiber capsule excipient"),
        ("magnesium stearate (e470b)", "neutral", "Tableting lubricant"),
        ("hydroxypropyl methylcellulose", "neutral", "Plant-derived vegan capsule shell"),
        ("tocopherols", "neutral", "Natural vitamin E antioxidant"),

        # --- HARMFUL (Amino-spiking agents, heavy glycemic fillers, banned/suspect dyes, artificial sweeteners, trans/palm oils) ---
        ("glycine", "harmful", "Cheap non-essential amino acid often used for nitrogen amino spiking"),
        ("l-glycine", "harmful", "Non-protein amino acid inflating Kjeldahl nitrogen protein claims"),
        ("taurine", "harmful", "Cheap free amino acid frequently used in protein amino spiking"),
        ("l-taurine", "harmful", "Free nitrogen compound inflating apparent protein counts"),
        ("l-alanine", "harmful", "Cheap non-essential amino acid used as an amino-spiking diluent"),
        ("alanine", "harmful", "Non-essential amino filler inflating nitrogen test results"),
        ("glutamine peptides", "harmful", "Low-cost peptide filler inflating protein totals"),
        ("free form amino acids", "harmful", "Unbound amino acids often masking lower intact whey"),
        ("added amino acid blend", "harmful", "Suspicious free-amino addition indicating potential amino spiking"),
        ("l-proline", "harmful", "Cheap collagen-linked amino acid used to pad nitrogen scores"),
        ("collagen peptides amino spike", "harmful", "Incomplete protein lowering true muscle-building PDCAAS"),
        ("maltodextrin", "harmful", "High-glycemic carbohydrate filler diluting protein purity"),
        ("maltodextrin powder", "harmful", "Cheap bulking starch causing blood-sugar spikes"),
        ("corn syrup solids", "harmful", "Refined glycemic syrup filler"),
        ("high fructose corn syrup", "harmful", "Lipogenic refined sugar syrup linked to metabolic stress"),
        ("glucose syrup", "harmful", "High-glycemic liquid sugar binder"),
        ("liquid glucose", "harmful", "Cheap refined sugar syrup"),
        ("dextrose", "harmful", "High-glycemic simple sugar filler"),
        ("invert sugar syrup", "harmful", "Added refined simple sugars"),
        ("sucrose", "harmful", "Added refined table sugar"),
        ("hydrogenated palm oil", "harmful", "Processed saturated fat / trans-fat risk oil"),
        ("partially hydrogenated vegetable oil", "harmful", "Industrial trans-fat source harmful to cardiovascular health"),
        ("fractionated palm kernel oil", "harmful", "Cheap heavily saturated confectionery fat"),
        ("palm oil", "harmful", "Low-cost refined oil reducing bar nutritional quality"),
        ("non dairy creamer", "harmful", "Contains corn syrup solids and hydrogenated vegetable oils"),
        ("modified food starch", "harmful", "Processed bulking carbohydrate filler"),
        ("sucralose", "harmful", "High-intensity synthetic sweetener (INS 955) linked to gut dysbiosis"),
        ("e955", "harmful", "Sucralose artificial sweetener"),
        ("acesulfame potassium", "harmful", "Synthetic sweetener (INS 950) often paired with sucralose"),
        ("ace-k", "harmful", "Acesulfame potassium artificial sweetener"),
        ("e950", "harmful", "Acesulfame potassium artificial sweetener"),
        ("aspartame", "harmful", "Synthetic dipeptide sweetener (E951) contraindicated for PKU"),
        ("e951", "harmful", "Aspartame artificial sweetener"),
        ("saccharin", "harmful", "Older synthetic coal-tar derived sweetener (E954)"),
        ("sodium saccharin", "harmful", "Synthetic sweetener with bitter aftertaste"),
        ("neotame", "harmful", "Ultra-potent synthetic aspartame analogue (E961)"),
        ("maltitol", "harmful", "High-GI sugar alcohol causing severe GI bloating and laxative effect"),
        ("maltitol syrup", "harmful", "Hidden high-glycemic polyol in 'sugar-free' protein bars"),
        ("sorbitol", "harmful", "Fermentable polyol causing osmotic diarrhea and cramps"),
        ("polydextrose", "harmful", "Synthetic bulking fiber causing GI gas in high amounts"),
        ("red 40", "harmful", "Synthetic petroleum food dye (Allura Red / E129)"),
        ("allura red", "harmful", "Synthetic azo food dye linked to hyperactivity concerns"),
        ("e129", "harmful", "Red 40 synthetic azo dye"),
        ("yellow 5", "harmful", "Tartrazine synthetic dye (E102) associated with allergic reactions"),
        ("tartrazine", "harmful", "Synthetic yellow azo dye (E102)"),
        ("e102", "harmful", "Yellow 5 tartrazine synthetic color"),
        ("yellow 6", "harmful", "Sunset Yellow synthetic azo dye (E110)"),
        ("sunset yellow", "harmful", "Synthetic petroleum-derived dye"),
        ("blue 1", "harmful", "Brilliant Blue synthetic colorant (E133)"),
        ("brilliant blue", "harmful", "Synthetic petroleum-derived dye"),
        ("titanium dioxide", "harmful", "Whitening nanoparticle additive (E171) restricted in EU food"),
        ("e171", "harmful", "Titanium dioxide whitening agent"),
        ("caramel color class iv", "harmful", "Ammonia-sulfite caramel dye potentially containing 4-MEI"),
        ("sodium benzoate", "harmful", "Synthetic preservative (E211) forming benzene with vitamin C"),
        ("potassium sorbate", "harmful", "Synthetic chemical preservative (E202)"),
        ("bha", "harmful", "Butylated hydroxyanisole synthetic antioxidant (E320)"),
        ("bht", "harmful", "Butylated hydroxytoluene synthetic preservative (E321)"),
        ("carrageenan", "harmful", "Inflammatory seaweed thickener linked to gut irritation"),
        ("propyl gallate", "harmful", "Synthetic fat preservative"),
        ("potassium bromate", "harmful", "Flour improver banned in multiple jurisdictions"),
        ("azodicarbonamide", "harmful", "Industrial dough conditioner linked to respiratory sensitization"),
        ("soybean oil hydrogenated", "harmful", "Hydrogenated industrial vegetable fat"),
        ("artificial chocolate flavor", "harmful", "Synthetic flavoring chemical blend"),
        ("artificial sweetener blend", "harmful", "Unspecified synthetic sweetener mix"),
        ("corn maltodextrin", "harmful", "Refined high-GI corn bulking filler"),
        ("fructose syrup", "harmful", "Added refined fructose sweetener"),
        ("whey nitrogen booster", "harmful", "Suspect non-protein nitrogen filler"),
        ("sucralose (ins 955)", "harmful", "High-intensity synthetic sweetener"),
        ("ins 955", "harmful", "Sucralose artificial sweetener"),
        ("acesulfame k (ins 950)", "harmful", "Synthetic artificial sweetener"),
        ("ins 950", "harmful", "Acesulfame potassium artificial sweetener"),
        ("acesulfame-k", "harmful", "Synthetic artificial sweetener"),
        ("aspartame (ins 951)", "harmful", "Synthetic dipeptide sweetener"),
        ("ins 951", "harmful", "Aspartame artificial sweetener"),
        ("sodium cyclamate", "harmful", "Banned/restricted synthetic sweetener (E952)"),
        ("e952", "harmful", "Cyclamate synthetic sweetener"),
        ("e954", "harmful", "Saccharin synthetic sweetener"),
        ("e965", "harmful", "Maltitol sugar alcohol causing GI distress"),
        ("ins 965", "harmful", "Maltitol polyol"),
        ("carrageenan (e407)", "harmful", "Inflammatory seaweed thickener"),
        ("e407", "harmful", "Carrageenan thickener"),
        ("ins 407", "harmful", "Carrageenan thickener"),
        ("polysorbate 80", "harmful", "Synthetic emulsifier (E433) linked to gut barrier disruption"),
        ("e433", "harmful", "Polysorbate 80 synthetic emulsifier"),
        ("e110", "harmful", "Sunset Yellow synthetic azo dye"),
        ("ins 110", "harmful", "Sunset Yellow synthetic dye"),
        ("ins 129", "harmful", "Allura Red synthetic dye"),
        ("ins 102", "harmful", "Tartrazine synthetic yellow dye"),
        ("carmoisine", "harmful", "Synthetic red azo dye (E122)"),
        ("e122", "harmful", "Carmoisine synthetic azo dye"),
        ("e124", "harmful", "Ponceau 4R synthetic red dye"),
        ("ponceau 4r", "harmful", "Synthetic red food dye"),
        ("e133", "harmful", "Brilliant Blue synthetic color"),
        ("ins 133", "harmful", "Brilliant Blue synthetic color"),
        ("e150d", "harmful", "Sulfite ammonia caramel color class IV"),
        ("caramel color (e150d)", "harmful", "Sulfite ammonia caramel color"),
        ("e211", "harmful", "Sodium benzoate preservative"),
        ("ins 211", "harmful", "Sodium benzoate preservative"),
        ("e202", "harmful", "Potassium sorbate preservative"),
        ("e320", "harmful", "BHA synthetic preservative"),
        ("e321", "harmful", "BHT synthetic preservative"),
        ("tbhq", "harmful", "Tertiary butylhydroquinone synthetic oil preservative (E319)"),
        ("palm olein", "harmful", "Refined low-cost palm oil fraction"),
        ("refined palm oil", "harmful", "Processed saturated palm oil filler"),
        ("vegetable shortening", "harmful", "Processed hydrogenated fat carrier"),
        ("dextrose monohydrate", "harmful", "Refined simple glucose filler"),
        ("maltodextrin (maize)", "harmful", "High-GI cornstarch filler"),
        ("sugar (sucrose)", "harmful", "Added refined table sugar"),
        ("refined sugar", "harmful", "Added glycemic sucrose"),
        ("l-glycine (free form)", "harmful", "Free glycine inflating protein assay"),
        ("taurine (free form)", "harmful", "Free taurine inflating Kjeldahl nitrogen"),
        ("beta-alanine amino spike", "harmful", "Free amino acid diluting intact protein"),
        ("creatine amino spike", "harmful", "Nitrogenous creatine added to whey to inflate crude protein"),
        ("hydrolyzed collagen", "harmful", "Incomplete protein lacking tryptophan often used to pad whey labels"),
        ("yohimbe bark extract", "harmful", "Stimulant alkaloid risk causing tachycardia & blood-pressure spikes"),
        ("yohimbine hcl", "harmful", "High-risk alpha-2 adrenergic stimulant"),
        ("rauwolfia vomitoria extract", "harmful", "Contains alpha-yohimbine stimulant"),
        ("alpha yohimbine", "harmful", "Potent rauwolscine stimulant"),
        ("rauwolscine", "harmful", "Potent yohimbine stereoisomer stimulant"),
        ("sinefrina", "harmful", "Synephrine stimulant alias"),
        ("theophylline", "harmful", "Bronchodilator xanthine stimulant"),
        ("phenethylamine hcl", "harmful", "Short-acting CNS stimulant"),

        # --- BANNED_WADA (Public WADA Prohibited List categories — MUST re-check official WADA list) ---
        ("dmaa", "banned_wada", "WADA S6 Prohibited Stimulant: 1,3-Dimethylamylamine (cardiovascular & doping risk)"),
        ("1,3-dimethylamylamine", "banned_wada", "WADA S6 Prohibited Stimulant (DMAA)"),
        ("methylhexanamine", "banned_wada", "WADA S6 Prohibited Stimulant (DMAA alias)"),
        ("geranamine", "banned_wada", "WADA S6 Prohibited Stimulant (DMAA trade alias)"),
        ("geranium stem extract", "banned_wada", "Frequently masks WADA S6 prohibited DMAA"),
        ("dmha", "banned_wada", "WADA S6 Prohibited Stimulant: Octodrine / 2-amino-6-methylheptane"),
        ("2-amino-6-methylheptane", "banned_wada", "WADA S6 Prohibited Stimulant (DMHA)"),
        ("octodrine", "banned_wada", "WADA S6 Prohibited Stimulant (DMHA)"),
        ("2-aminoisoheptane", "banned_wada", "WADA S6 Prohibited Stimulant (DMHA alias)"),
        ("kigelia africana extract", "banned_wada", "Botanical alias commonly hiding prohibited DMHA"),
        ("juglans regia extract", "banned_wada", "Walnut bark alias frequently hiding synthetic DMHA"),
        ("dmba", "banned_wada", "WADA S6 Prohibited Stimulant: AMP Citrate / 1,3-dimethylbutylamine"),
        ("amp citrate", "banned_wada", "WADA S6 Prohibited Stimulant (DMBA)"),
        ("1,3-dimethylbutylamine", "banned_wada", "WADA S6 Prohibited Stimulant (DMBA)"),
        ("ephedrine", "banned_wada", "WADA S6 Prohibited Stimulant (exceeds urine threshold / unsafe)"),
        ("ephedra sinica", "banned_wada", "Source of WADA S6 prohibited ephedrine alkaloids"),
        ("ma huang extract", "banned_wada", "Botanical source of prohibited ephedrine"),
        ("methylephedrine", "banned_wada", "WADA S6 Prohibited Stimulant"),
        ("pseudoephedrine", "banned_wada", "WADA S6 Prohibited Stimulant above threshold"),
        ("methylsynephrine", "banned_wada", "WADA S6 Prohibited Stimulant (Oxilofrine)"),
        ("oxilofrine", "banned_wada", "WADA S6 Prohibited Stimulant"),
        ("synephrine", "banned_wada", "Monitored / restricted sympathomimetic stimulant in athletic testing"),
        ("bitter orange extract", "banned_wada", "Source of synephrine/octopamine stimulant alkaloids"),
        ("octopamine", "banned_wada", "WADA S6 Prohibited Stimulant"),
        ("higenamine", "banned_wada", "WADA S3 Prohibited Beta-2 Agonist (also found in pre-workouts)"),
        ("norcoclaurine", "banned_wada", "WADA S3 Prohibited Beta-2 Agonist (Higenamine alias)"),
        ("bmpea", "banned_wada", "WADA S6 Prohibited Amphetamine-isomer Stimulant"),
        ("beta-methylphenethylamine", "banned_wada", "WADA S6 Prohibited Stimulant (BMPEA)"),
        ("acacia rigidula extract", "banned_wada", "Often adulterated with WADA-prohibited BMPEA/phenethylamines"),
        ("phenylethylamine", "banned_wada", "WADA S6 Structurally related phenethylamine stimulant risk"),
        ("n-methyl-tyramine", "banned_wada", "Sympathomimetic alkaloid flagged in athletic doping screens"),
        ("hordenine", "banned_wada", "Prohibited-category sympathomimetic alkaloid in sports nutrition"),
        ("modafinil", "banned_wada", "WADA S6 Prohibited Wakefulness Stimulant"),
        ("adrafinil", "banned_wada", "WADA S6 Prohibited Modafinil prodrug"),
        ("phenylpiracetam", "banned_wada", "WADA S6 Prohibited Stimulant"),
        ("ostarine", "banned_wada", "WADA S1 Prohibited Anabolic Agent (SARM MK-2866)"),
        ("mk-2866", "banned_wada", "WADA S1 Prohibited SARM (Ostarine)"),
        ("enobosarm", "banned_wada", "WADA S1 Prohibited SARM (Ostarine)"),
        ("ligandrol", "banned_wada", "WADA S1 Prohibited Anabolic Agent (SARM LGD-4033)"),
        ("lgd-4033", "banned_wada", "WADA S1 Prohibited SARM (Ligandrol)"),
        ("rad140", "banned_wada", "WADA S1 Prohibited Anabolic Agent (Testolone SARM)"),
        ("testolone", "banned_wada", "WADA S1 Prohibited SARM (RAD-140)"),
        ("andarine", "banned_wada", "WADA S1 Prohibited SARM (S-4)"),
        ("yk11", "banned_wada", "WADA S1 Prohibited Myostatin-inhibiting Anabolic SARM"),
        ("cardarine", "banned_wada", "WADA S4 Prohibited Metabolic Modulator (GW501516)"),
        ("gw501516", "banned_wada", "WADA S4 Prohibited PPAR-delta Agonist (Cardarine)"),
        ("stenabolic", "banned_wada", "WADA S4 Prohibited Metabolic Modulator (SR9009)"),
        ("sr9009", "banned_wada", "WADA S4 Prohibited Rev-ErbA Agonist"),
        ("ibutamoren", "banned_wada", "WADA S2 Prohibited Growth Hormone Secretagogue (MK-677)"),
        ("mk-677", "banned_wada", "WADA S2 Prohibited GH Secretagogue"),
        ("dhea", "banned_wada", "WADA S1 Prohibited Anabolic Prohormone (Dehydroepiandrosterone)"),
        ("dehydroepiandrosterone", "banned_wada", "WADA S1 Prohibited Anabolic Agent"),
        ("androstenedione", "banned_wada", "WADA S1 Prohibited Anabolic Steroid Precursor"),
        ("1-androsterone", "banned_wada", "WADA S1 Prohibited Anabolic Prohormone"),
        ("clenbuterol", "banned_wada", "WADA S1 Prohibited Anabolic Agent"),
        ("arimistane", "banned_wada", "WADA S4 Prohibited Aromatase Inhibitor"),
        ("androst-3,5-diene-7,17-dione", "banned_wada", "WADA S4 Prohibited Anti-Estrogenic Agent"),
        ("furosemide", "banned_wada", "WADA S5 Prohibited Loop Diuretic / Masking Agent"),
        ("hydrochlorothiazide", "banned_wada", "WADA S5 Prohibited Thiazide Diuretic"),
        ("sibutramine", "banned_wada", "WADA S6 Prohibited Stimulant / Adulterant in fat burners"),
        ("phenolphthalein", "banned_wada", "Prohibited hidden laxative adulterant in weight-loss blends"),
        ("deanol", "banned_wada", "Stimulant compound restricted in competitive testing"),
        ("methyltestosterone", "banned_wada", "WADA S1 Prohibited Oral Anabolic Steroid"),
        ("1-androstenediol", "banned_wada", "WADA S1 Prohibited Anabolic Prohormone"),
        ("4-androstenedione", "banned_wada", "WADA S1 Prohibited Anabolic Steroid Precursor"),
        ("methasterone", "banned_wada", "WADA S1 Prohibited Designer Anabolic Steroid (Superdrol)"),
        ("trenbolone", "banned_wada", "WADA S1 Prohibited Anabolic Steroid"),
        ("tadalafil", "banned_wada", "Undeclared prescription PDE5 inhibitor adulterant"),
        ("sildenafil", "banned_wada", "Undeclared prescription PDE5 inhibitor adulterant"),
        ("tribulus terrestris", "harmful", "Athlete contamination risk herb (flagged by anti-doping bodies)"),
        ("1,4-dimethylamylamine", "banned_wada", "WADA S6 Prohibited Stimulant (DMAA isomer)"),
        ("methylhexaneamine", "banned_wada", "WADA S6 Prohibited Stimulant (DMAA)"),
        ("forthane", "banned_wada", "WADA S6 Prohibited Stimulant (DMAA legacy alias)"),
        ("floradrene", "banned_wada", "WADA S6 Prohibited Stimulant"),
        ("dmha (2-aminoisoheptane)", "banned_wada", "WADA S6 Prohibited Stimulant"),
        ("aconite extract", "banned_wada", "Contains higenamine (WADA S3 Prohibited Beta-2 Agonist)"),
        ("tinospora crispa", "banned_wada", "Botanical source of WADA S3 prohibited higenamine"),
        ("nandina domestica", "banned_wada", "Botanical source of higenamine"),
        ("lotus plumule extract", "banned_wada", "Source of WADA S3 prohibited higenamine"),
        ("ephedra viridis", "banned_wada", "Botanical source of prohibited ephedrine"),
        ("synephrine hcl", "harmful", "WADA 2026 Monitoring Program stimulant (not prohibited, but high cardiac/contamination caution)"),
        ("citrus aurantium (synephrine)", "harmful", "Botanical source of synephrine under WADA 2026 Monitoring Program"),
        ("s-23", "banned_wada", "WADA S1 Prohibited Anabolic SARM"),
        ("acp-105", "banned_wada", "WADA S1 Prohibited Anabolic SARM"),
        ("s-4 (andarine)", "banned_wada", "WADA S1 Prohibited Anabolic SARM"),
        ("mk-2866 (ostarine)", "banned_wada", "WADA S1 Prohibited Anabolic SARM"),
        ("rad-140 (testolone)", "banned_wada", "WADA S1 Prohibited Anabolic SARM"),
        ("gw-501516", "banned_wada", "WADA S4 Prohibited Metabolic Modulator"),
        ("sr-9009", "banned_wada", "WADA S4 Prohibited Metabolic Modulator"),
        ("7-keto dhea", "banned_wada", "WADA S1 Prohibited Anabolic Prohormone metabolite"),
        ("epiandrosterone", "banned_wada", "WADA S1 Prohibited Anabolic Prohormone"),
        ("turkesterone (adulteration risk)", "harmful", "Often contaminated or inaccurately dosed ecdysteroid"),
        ("ecdysterone (monitored)", "harmful", "WADA Monitoring Program compound"),
        ("oxandrolone", "banned_wada", "WADA S1 Prohibited Anabolic Steroid"),
        ("stanozolol", "banned_wada", "WADA S1 Prohibited Anabolic Steroid"),
        ("methandienone", "banned_wada", "WADA S1 Prohibited Anabolic Steroid"),
        ("boldenone", "banned_wada", "WADA S1 Prohibited Anabolic Steroid"),
        ("spironolactone", "banned_wada", "WADA S5 Prohibited Diuretic / Masking Agent"),
        ("bumetanide", "banned_wada", "WADA S5 Prohibited Loop Diuretic"),
        ("torasemide", "banned_wada", "WADA S5 Prohibited Diuretic"),
        ("tamoxifen", "banned_wada", "WADA S4 Prohibited Anti-Estrogen SERM"),
        ("clomiphene", "banned_wada", "WADA S4 Prohibited SERM"),
        ("anastrozole", "banned_wada", "WADA S4 Prohibited Aromatase Inhibitor"),
        ("letrozole", "banned_wada", "WADA S4 Prohibited Aromatase Inhibitor"),
        ("exemestane", "banned_wada", "WADA S4 Prohibited Aromatase Inhibitor"),
        ("picamilon", "banned_wada", "Undeclared GABA-niacin drug ingredient flagged by FDA"),
        ("phenibut", "banned_wada", "Unapproved CNS depressant adulterant"),
        ("tianeptine", "banned_wada", "Unapproved antidepressant adulterant"),
        ("vinpocetine", "harmful", "Restricted vasodilator compound in sports nutrition"),
        ("hordenine hcl", "banned_wada", "WADA-restricted sympathomimetic alkaloid"),
        ("halostachys capsica", "banned_wada", "Botanical source of restricted beta-phenethylamines"),
        ("dinitrophenol (dnp)", "banned_wada", "Lethal industrial metabolic uncoupler"),
        ("2,4-dinitrophenol", "banned_wada", "Toxic banned fat-loss compound"),
        # --- WADA 2026 S0/S1/S2/S4/S6/S7/S8 EXPANSION ---
        ("bpc-157", "banned_wada", "WADA 2026 S0 Non-Approved Substance (experimental peptide)"),
        ("body protection compound 157", "banned_wada", "WADA 2026 S0 Non-Approved Substance (BPC-157)"),
        ("cjc-1295", "banned_wada", "WADA 2026 S2 Prohibited Growth Hormone Releasing Factor"),
        ("ipamorelin", "banned_wada", "WADA 2026 S2 Prohibited Growth Hormone Secretagogue"),
        ("ghrp-6", "banned_wada", "WADA 2026 S2 Prohibited Growth Hormone Releasing Peptide"),
        ("ghrp-2", "banned_wada", "WADA 2026 S2 Prohibited Growth Hormone Releasing Peptide"),
        ("hexarelin", "banned_wada", "WADA 2026 S2 Prohibited Growth Hormone Secretagogue"),
        ("aod-9604", "banned_wada", "WADA 2026 S2 Prohibited hGH Peptide Fragment"),
        ("tb-500", "banned_wada", "WADA 2026 S2 Prohibited Thymosin Beta-4 peptide"),
        ("thymosin beta-4", "banned_wada", "WADA 2026 S2 Prohibited Peptide Hormone"),
        ("meldonium", "banned_wada", "WADA 2026 S4 Prohibited Metabolic Modulator"),
        ("mildronate", "banned_wada", "WADA 2026 S4 Prohibited Metabolic Modulator (Meldonium)"),
        ("trimetazidine", "banned_wada", "WADA 2026 S4 Prohibited Metabolic Modulator"),
        ("bam15", "banned_wada", "WADA 2026 S4 Prohibited Mitochondrial Uncoupler"),
        ("mots-c", "banned_wada", "WADA 2026 S4 Prohibited AMPK-activating Peptide"),
        ("aicar", "banned_wada", "WADA 2026 S4 Prohibited AMPK Activator"),
        ("sr9011", "banned_wada", "WADA 2026 S4 Prohibited Rev-ErbA Agonist"),
        ("salbutamol", "banned_wada", "WADA 2026 S3 Prohibited Beta-2 Agonist outside therapeutic limits"),
        ("tetrahydrocannabinol", "banned_wada", "WADA 2026 S8 Prohibited Cannabinoid In-Competition"),
        ("delta-9-thc", "banned_wada", "WADA 2026 S8 Prohibited Cannabinoid"),
        ("tramadol", "banned_wada", "WADA 2026 S7 Prohibited Narcotic In-Competition"),
        ("tuaminoheptane", "banned_wada", "WADA 2026 S6 Prohibited Stimulant"),
        ("oxilofrine", "banned_wada", "WADA 2026 S6 Prohibited Stimulant (methylsynephrine)"),
        ("bmpea", "banned_wada", "WADA 2026 S6 Prohibited Amphetamine-isomer Stimulant"),
        ("modafinil", "banned_wada", "WADA 2026 S6 Prohibited Wakefulness Stimulant"),
        ("adrafinil", "banned_wada", "WADA 2026 S6 Prohibited Stimulant prodrug"),
        ("yk-11", "banned_wada", "WADA 2026 S1 Prohibited Steroidal SARM"),
        ("ligandrol lgd-4033", "banned_wada", "WADA 2026 S1 Prohibited Anabolic SARM"),
        ("ibutamoren mk-677", "banned_wada", "WADA 2026 S2 Prohibited GH Secretagogue"),
        # --- ELECTROLYTES, RTD SHAKES, VITAMINS & BOTANICALS EXPANSION ---
        ("purified water", "neutral", "Standard liquid RTD beverage base"),
        ("milk solids", "beneficial", "Complete dairy protein and calcium base in RTD shakes"),
        ("cultured buttermilk solids", "beneficial", "Fermented dairy RTD beverage base"),
        ("gellan gum", "neutral", "Hydrocolloid suspension stabilizer (E418)"),
        ("locust bean gum", "neutral", "Natural seed thickener and RTD stabilizer (E410)"),
        ("trisodium citrate", "beneficial", "Buffering sodium electrolyte salt (E331)"),
        ("tripotassium citrate", "beneficial", "Alkalinizing potassium hydration salt"),
        ("dipotassium phosphate", "neutral", "Buffering electrolyte phosphate salt (E340)"),
        ("disodium phosphate", "neutral", "Dairy shake buffering salt (E339)"),
        ("magnesium sulfate", "neutral", "Electrolyte magnesium sulfate salt"),
        ("magnesium malate", "beneficial", "Bioavailable magnesium malate electrolyte"),
        ("calcium lactate", "beneficial", "Absorbable calcium hydration salt"),
        ("zinc sulfate", "beneficial", "Immune & recovery trace zinc mineral"),
        ("dextrose monohydrate", "neutral", "Fast-absorbing hydration & carbohydrate monomer"),
        ("vitamin k1", "beneficial", "Essential fat-soluble K1 vitamin"),
        ("vitamin k2 mk-7", "beneficial", "Bioactive menaquinone-7 vitamin"),
        ("thiamine mononitrate", "beneficial", "Vitamin B1 energy cofactor"),
        ("riboflavin", "beneficial", "Vitamin B2 cellular energy cofactor"),
        ("biotin", "beneficial", "Vitamin B7 macronutrient metabolism cofactor"),
        ("selenomethionine", "beneficial", "Bioavailable selenium trace mineral"),
        ("copper bisglycinate", "beneficial", "Chelated trace copper cofactor"),
        ("chromium picolinate", "neutral", "Glucose metabolism trace mineral"),
        ("forskolin", "neutral", "Botanical thermogenic cAMP activator"),
        ("theobromine", "neutral", "Smooth cocoa methylxanthine stimulant"),
        ("huperzine a", "beneficial", "Nootropic acetylcholine focus compound"),
        ("green coffee bean extract", "neutral", "Natural chlorogenic acid and caffeine botanical"),
        ("garcinia cambogia extract", "neutral", "Botanical fruit extract with hydroxycitric acid"),
        ("conjugated linoleic acid", "neutral", "Fatty acid isomer weight-management lipid"),
        ("capsicum extract", "neutral", "Thermogenic cayenne capsaicinoid extract"),
        ("cannabidiol (cbd isolate)", "beneficial", "WADA 2026 S8 explicit CBD recovery exception (ensure THC-free purity)"),
        ("synthetic caffeine", "neutral", "Legal CNS ergogenic compound (monitored under WADA Monitoring Program)"),
        ("fd&c red 40", "harmful", "Synthetic azo food colorant (E129)"),
        ("fd&c yellow 5", "harmful", "Synthetic tartrazine azo dye (E102)"),
        ("fd&c blue 1", "harmful", "Synthetic brilliant blue food dye (E133)"),
        ("acesulfame potassium", "harmful", "Artificial zero-calorie sweetener (E950)"),
        ("sucralose", "harmful", "High-intensity artificial chlorocarbon sweetener (E955)"),
        ("aspartame", "harmful", "Artificial dipeptide sweetener (E951)"),
        ("high fructose corn syrup", "harmful", "Refined high-fructose liquid sugar"),
        ("partially hydrogenated vegetable oil", "harmful", "Artificial trans-fat industrial lipid"),
        # --- OATS, COMPLEX GRAINS & FUNCTIONAL SEED/PROTEIN TOPPINGS ---
        ("rolled oats", "beneficial", "100% wholegrain complex carbohydrate & soluble beta-glucan fiber source"),
        ("jumbo rolled oats", "beneficial", "Minimally processed wholegrain thick-cut oats rich in beta-glucan"),
        ("steel cut oats", "beneficial", "Low-GI unrolled whole oat groats supporting sustained energy"),
        ("instant oats", "beneficial", "Quick-cooking pre-steamed wholegrain oat carbohydrate source"),
        ("high protein oats", "beneficial", "Protein-fortified wholegrain oats pairing soluble fiber with whey/plant protein"),
        ("oat bran", "beneficial", "Fiber-dense outer oat layer rich in cholesterol-lowering beta-glucan"),
        ("oat beta glucan", "beneficial", "Clinical prebiotic soluble oat fiber supporting cardiovascular & glycemic health"),
        ("overnight oats blend", "beneficial", "Cold-soak wholegrain oat & seed nutrition matrix"),
        ("masala oats seasoning", "neutral", "Savory Indian spice and dried vegetable oat seasoning"),
        ("pumpkin seeds", "beneficial", "Whole seed rich in magnesium, zinc, and healthy fats"),
        ("sunflower seeds", "beneficial", "Whole seed rich in Vitamin E and monounsaturated lipids"),
        ("freeze dried berries", "beneficial", "Antioxidant-rich natural fruit pieces with zero added syrups"),
        ("jaggery powder", "neutral", "Unrefined cane sweetener supplying trace minerals (caloric sugar)"),
        ("dates paste", "beneficial", "Whole-fruit potassium & natural fiber binding sweetener"),
        ("dehydrated vegetables", "neutral", "Dried vegetable inclusions for savory high-protein oats"),
        # --- FISH OIL, TABLETS, CAPSULES, SOFTGELS & JOINT/ADAPTOGEN SUPPLEMENTS ---
        ("eicosapentaenoic acid", "beneficial", "Anti-inflammatory marine EPA omega-3 fatty acid"),
        ("docosahexaenoic acid", "beneficial", "Neuroprotective & cardiovascular marine DHA omega-3 fatty acid"),
        ("molecularly distilled fish oil", "beneficial", "Heavy-metal-purified marine omega-3 concentrate"),
        ("triglyceride fish oil", "beneficial", "High-bioavailability re-esterified triglyceride omega-3 oil"),
        ("krill oil", "beneficial", "Phospholipid-bound marine omega-3 with natural astaxanthin"),
        ("flaxseed oil", "beneficial", "Vegan ALA omega-3 lipid softgel source"),
        ("shilajit extract", "beneficial", "Standardized Himalayan fulvic-acid resin supporting mitochondrial vitality"),
        ("fulvic acid", "beneficial", "Bioactive humic mineral transport compound in standardized shilajit"),
        ("tribulus terrestris extract", "neutral", "Traditional botanical extract for vitality support (verify third-party purity)"),
        ("fenugreek seed extract", "beneficial", "Standardized saponin extract supporting glucose disposal and recovery"),
        ("safed musli extract", "neutral", "Ayurvedic botanical root adaptogen"),
        ("calcium citrate malate", "beneficial", "Highly bioavailable bone mineral salt"),
        ("iron bisglycinate", "beneficial", "Chelated non-constipating hemoglobin iron"),
        ("zinc magnesium aspartate", "beneficial", "ZMA recovery & sleep mineral complex"),
        ("boron citrate", "neutral", "Trace bone & hormone cofactor mineral"),
        ("astaxanthin", "beneficial", "Potent carotenoid antioxidant protecting lipid membranes"),
        ("melatonin", "beneficial", "Circadian sleep-onset recovery hormone (take pre-sleep only)"),
        ("conjugated linoleic acid", "neutral", "Softgel fatty acid isomer supporting lipid metabolism"),
        ("green tea catechin egcg", "beneficial", "Standardized antioxidant polyphenol extract"),
        ("choline bitartrate", "beneficial", "Essential acetylcholine neurotransmitter precursor"),
        ("myo-inositol", "beneficial", "Insulin-signaling & cellular recovery B-vitaminoid"),
        ("enteric coating", "neutral", "pH-resistant softgel layer preventing fishy reflux"),
        ("croscarmellose sodium", "neutral", "Standard pharmaceutical tablet disintegrant allowing rapid dissolution"),
        ("stearic acid", "neutral", "Common vegetable-derived tablet compression lubricant"),
        ("polyvinyl alcohol", "neutral", "Moisture-barrier tablet film coating polymer"),
        ("ethylcellulose", "neutral", "Extended-release tablet coating excipient"),
        # --- LIQUID GYM DRINKS, RTD SHAKES & HYDRATION SOLUTIONS ---
        ("ultra filtered skim milk", "beneficial", "High-protein reduced-lactose liquid dairy base for RTD shakes"),
        ("coconut water concentrate", "beneficial", "Natural potassium-rich liquid electrolyte hydration base"),
        ("l-carnitine liquid", "beneficial", "Fast-absorbing liquid fatty-acid transport ergogenic"),
        ("branched chain amino acids", "beneficial", "Essential L-Leucine, L-Isoleucine & L-Valine 2:1:1 intra-workout complex"),
        ("calcium hmb", "beneficial", "Anti-catabolic leucine metabolite reducing exercise muscle breakdown"),
        ("phosphoric acid", "harmful", "Acidulant reducing beverage pH and enamel mineral balance"),
        ("sodium hexametaphosphate", "neutral", "RTD beverage stabilizer preventing calcium sedimentation"),
        ("potassium sorbate", "neutral", "Standard beverage mold inhibitor (E202)"),
        ("sodium benzoate", "harmful", "Synthetic beverage preservative (E211)"),
        ("titanium dioxide", "harmful", "White pigment excipient banned in EU foods (E171)"),
        # --- UNSEEN AMINO-SPIKING COMPOUNDS & MATRIX DISGUISES ---
        ("l-glutamine peptide blend", "harmful", "Nitrogen-inflating peptide filler used to artificially boost protein scores"),
        ("l-proline filler", "harmful", "Inexpensive non-essential amino acid used in nitrogen spiking"),
        ("l-serine amino filler", "harmful", "Cheap non-essential amino filler inflating crude protein assays"),
        ("trimethylglycine (tmg)", "harmful", "Nitrogenous methyl-donor filler inflating protein percentage when listed in whey"),
        ("free-form amino matrix", "harmful", "Undisclosed free amino acid blend masking protein dilution"),
        ("hydrolyzed gelatin filler", "harmful", "Low-BV collagenous gelatin protein lowering EAA muscle-building quality"),
        ("glycine usp", "harmful", "Pharmaceutical-grade glycine used to skew nitrogen tests"),
        ("taurine usp", "harmful", "Free-form taurine inflating total nitrogen metrics"),
    ]

    csv_path = DATA_DIR / "ingredients.csv"
    with csv_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["ingredient", "class", "notes"])
        writer.writerows(rows)

    print(f"[ingredients.csv] Wrote {len(rows)} labeled rows to {csv_path}")
    return csv_path


def build_spiking_dataset(n_rows: int = 2400, seed: int = 42) -> Path:
    """
    Generate synthetic amino-spiking dataset (/ml-service/data/spiking.csv).

    Covers unseen proteins, single-spiker formulas (one early free amino),
    multi-spiker blends, plant/gainer spiked formulas, proprietary-blend spikes,
    clean whey isolates, clean RTD shakes, and non-protein formulas (creatine,
    electrolytes, pre-workouts).
    """
    rng = np.random.default_rng(seed)
    records = []

    for i in range(n_rows):
        archetype = rng.choice(
            [
                "clean_whey",
                "clean_rtd_shake",
                "clean_non_protein",
                "single_early_spike",
                "mild_spike",
                "heavy_spike",
                "gainer_plant_spike",
                "prop_blend_spike",
            ],
            p=[0.22, 0.12, 0.16, 0.12, 0.11, 0.12, 0.08, 0.07],
        )

        if archetype == "clean_whey":
            free_amino_count = int(rng.choice([0, 0, 0, 1]))
            min_pos = 1.0 if free_amino_count == 0 else float(rng.uniform(0.75, 0.98))
            mean_pos = min_pos
            has_prop = 0
            claimed_protein = float(rng.uniform(20.0, 29.0))
            expected_protein = claimed_protein - float(rng.uniform(-0.8, 1.3))
            is_spiked = 0

        elif archetype == "clean_rtd_shake":
            free_amino_count = 0
            min_pos = 1.0
            mean_pos = 1.0
            has_prop = 0
            claimed_protein = float(rng.uniform(14.0, 30.0))
            expected_protein = claimed_protein - float(rng.uniform(-0.5, 1.0))
            is_spiked = 0

        elif archetype == "clean_non_protein":
            free_amino_count = int(rng.integers(0, 3))
            min_pos = float(rng.uniform(0.05, 0.5)) if free_amino_count > 0 else 1.0
            mean_pos = float(min(1.0, min_pos + rng.uniform(0.05, 0.3))) if free_amino_count > 0 else 1.0
            has_prop = int(rng.choice([0, 1], p=[0.75, 0.25]))
            claimed_protein = 0.0
            expected_protein = 0.0
            is_spiked = 0

        elif archetype == "single_early_spike":
            # Unseen brand putting 1 high-dose spiking amino (e.g. Glycine or Taurine) right near top
            free_amino_count = 1
            min_pos = float(rng.uniform(0.06, 0.38))
            mean_pos = min_pos
            has_prop = int(rng.choice([0, 1], p=[0.75, 0.25]))
            claimed_protein = float(rng.uniform(20.0, 28.0))
            protein_gap = float(rng.uniform(3.2, 7.8))
            expected_protein = max(6.0, claimed_protein - protein_gap)
            is_spiked = 1

        elif archetype == "gainer_plant_spike":
            free_amino_count = int(rng.integers(2, 5))
            min_pos = float(rng.uniform(0.12, 0.55))
            mean_pos = float(min(1.0, min_pos + rng.uniform(0.05, 0.25)))
            has_prop = int(rng.choice([0, 1], p=[0.5, 0.5]))
            claimed_protein = float(rng.uniform(18.0, 32.0))
            protein_gap = float(rng.uniform(4.5, 12.0))
            expected_protein = max(5.0, claimed_protein - protein_gap)
            is_spiked = 1

        elif archetype == "mild_spike":
            free_amino_count = int(rng.integers(1, 3))
            min_pos = float(rng.uniform(0.30, 0.65))
            mean_pos = float(min(1.0, min_pos + rng.uniform(0.05, 0.25)))
            has_prop = int(rng.choice([0, 1], p=[0.6, 0.4]))
            claimed_protein = float(rng.uniform(22.0, 26.0))
            protein_gap = float(rng.uniform(3.0, 6.5))
            expected_protein = max(5.0, claimed_protein - protein_gap)
            is_spiked = 1

        elif archetype == "heavy_spike":
            free_amino_count = int(rng.integers(2, 6))
            min_pos = float(rng.uniform(0.05, 0.35))
            mean_pos = float(min(1.0, min_pos + rng.uniform(0.05, 0.25)))
            has_prop = int(rng.choice([0, 1], p=[0.4, 0.6]))
            claimed_protein = float(rng.uniform(24.0, 30.0))
            protein_gap = float(rng.uniform(7.5, 16.0))
            expected_protein = max(4.0, claimed_protein - protein_gap)
            is_spiked = 1

        else:  # prop_blend_spike
            free_amino_count = int(rng.integers(2, 5))
            min_pos = float(rng.uniform(0.10, 0.45))
            mean_pos = float(min(1.0, min_pos + rng.uniform(0.05, 0.20)))
            has_prop = 1
            claimed_protein = float(rng.uniform(22.0, 28.0))
            protein_gap = float(rng.uniform(5.5, 13.5))
            expected_protein = max(5.0, claimed_protein - protein_gap)
            is_spiked = 1

        protein_gap_g = round(claimed_protein - expected_protein, 2)
        records.append({
            "min_spiking_position": round(min_pos, 3),
            "mean_spiking_position": round(mean_pos, 3),
            "free_amino_count": free_amino_count,
            "has_proprietary_blend": has_prop,
            "claimed_protein_g": round(claimed_protein, 2),
            "expected_protein_g": round(expected_protein, 2),
            "protein_gap_g": protein_gap_g,
            "is_spiked": is_spiked,
        })

    df = pd.DataFrame(records)
    csv_path = DATA_DIR / "spiking.csv"
    df.to_csv(csv_path, index=False)
    print(f"[spiking.csv] Wrote {len(df)} synthetic rows to {csv_path}")
    return csv_path


def build_scores_dataset(n_rows: int = 3600, seed: int = 42) -> Path:
    """
    Generate balanced synthetic Purity / Health Score dataset (/ml-service/data/scores.csv)
    across all gym & sports nutrition categories (0-100 scale):
      - Clean whey/plant isolates & clean creatine (80-96)
      - Clean oats & complex wholegrains / protein oats (76-94)
      - Clean tablets, fish oil softgels, electrolytes & RTD drinks (74-92)
      - Average blends, masala oats & intra-workouts (54-76)
      - Sugary gainers, protein bars & energy drinks (30-58)
      - Amino-spiked proteins (20-45)
      - Proprietary-blend pre-workouts/fat burners with hidden doses (35-60)
      - WADA-prohibited or adulterated products (1-20)
    Note: Varies blend_transparency across transparent, semi-disclosed (0.45-0.75),
    and opaque (0.0-0.25) so feature importances remain balanced across safety & nutrition factors.
    """
    rng = np.random.default_rng(seed)
    rows = []

    archetypes = [
        "clean_isolate",
        "clean_oats_grains",
        "clean_electrolyte_multi_rtd",
        "average_blend",
        "sugary_artificial",
        "amino_spiked",
        "proprietary_hidden",
        "banned_laced",
    ]
    probs = [0.14, 0.10, 0.14, 0.16, 0.13, 0.13, 0.10, 0.10]

    for _ in range(n_rows):
        archetype = rng.choice(archetypes, p=probs)

        if archetype == "clean_isolate":
            protein_per_serving_g = float(rng.uniform(23.5, 29.0))
            serving_size_g = float(rng.uniform(28.0, 34.0))
            protein_percent = round(min(96.0, (protein_per_serving_g / serving_size_g) * 100.0), 2)
            sugar_g = float(rng.uniform(0.0, 1.5))
            harmful_count = int(rng.choice([0, 0, 0, 1]))
            banned_count = 0
            artificial_sweetener_count = int(rng.choice([0, 0, 1]))
            artificial_color_count = 0
            spiking_prob = float(rng.uniform(0.01, 0.10))
            blend_transparency = float(rng.choice([1.0, 0.85, 0.70]))
            unrecognized_ratio = float(rng.uniform(0.0, 0.08))
            ocr_match_confidence = float(rng.uniform(0.84, 1.0))
            target = (
                86.0
                + (protein_percent - 75.0) * 0.32
                + (ocr_match_confidence - 0.85) * 16.0
                - harmful_count * 4.5
                - artificial_sweetener_count * 3.2
                - sugar_g * 1.4
                - unrecognized_ratio * 16.0
                - spiking_prob * 10.0
            )

        elif archetype == "clean_oats_grains":
            # Rolled oats, steel-cut oats, instant oats, high-protein oats (40-100g serving, 5-22g protein)
            is_high_protein = bool(rng.random() < 0.55)
            serving_size_g = float(rng.uniform(40.0, 60.0))
            protein_per_serving_g = float(rng.uniform(12.0, 22.0)) if is_high_protein else float(rng.uniform(5.0, 9.0))
            protein_percent = round((protein_per_serving_g / serving_size_g) * 100.0, 2)
            sugar_g = float(rng.uniform(0.5, 4.5))
            harmful_count = int(rng.choice([0, 0, 0, 1]))
            banned_count = 0
            artificial_sweetener_count = int(rng.choice([0, 0, 1])) if is_high_protein else 0
            artificial_color_count = 0
            spiking_prob = float(rng.uniform(0.01, 0.08))
            blend_transparency = float(rng.choice([1.0, 0.85, 0.70]))
            unrecognized_ratio = float(rng.uniform(0.0, 0.10))
            ocr_match_confidence = float(rng.uniform(0.82, 1.0))
            target = (
                87.0
                + (protein_percent * 0.08)
                + (ocr_match_confidence - 0.82) * 10.0
                - harmful_count * 4.5
                - artificial_sweetener_count * 3.0
                - max(0.0, sugar_g - 2.0) * 1.6
                - unrecognized_ratio * 14.0
                - spiking_prob * 10.0
            )

        elif archetype == "clean_electrolyte_multi_rtd":
            # Electrolytes, daily multivitamins, clean creatine, or RTD protein shakes (0-25g protein)
            is_rtd = bool(rng.random() < 0.45)
            protein_per_serving_g = float(rng.uniform(14.0, 25.0)) if is_rtd else 0.0
            serving_size_g = float(rng.uniform(200.0, 330.0)) if is_rtd else float(rng.uniform(3.5, 16.0))
            protein_percent = round(min(40.0, (protein_per_serving_g / max(1.0, serving_size_g)) * 100.0), 2) if is_rtd else 0.0
            sugar_g = float(rng.uniform(0.0, 3.0))
            harmful_count = int(rng.choice([0, 0, 1, 1]))
            banned_count = 0
            artificial_sweetener_count = int(rng.choice([0, 1, 1]))
            artificial_color_count = 0
            spiking_prob = float(rng.uniform(0.01, 0.12))
            blend_transparency = float(rng.choice([1.0, 0.85, 0.70]))
            unrecognized_ratio = float(rng.uniform(0.0, 0.15))
            ocr_match_confidence = float(rng.uniform(0.80, 1.0))
            target = (
                85.5
                + (0.5 if is_rtd else 0.0)
                + (ocr_match_confidence - 0.80) * 12.0
                - harmful_count * 4.5
                - artificial_sweetener_count * 3.0
                - sugar_g * 1.8
                - unrecognized_ratio * 14.0
                - spiking_prob * 10.0
            )

        elif archetype == "average_blend":
            protein_per_serving_g = float(rng.uniform(18.0, 24.5))
            serving_size_g = float(rng.uniform(31.0, 42.0))
            protein_percent = round((protein_per_serving_g / serving_size_g) * 100.0, 2)
            sugar_g = float(rng.uniform(1.5, 5.0))
            harmful_count = int(rng.integers(1, 3))
            banned_count = 0
            artificial_sweetener_count = int(rng.integers(1, 3))
            artificial_color_count = int(rng.choice([0, 0, 1]))
            spiking_prob = float(rng.uniform(0.08, 0.30))
            blend_transparency = float(rng.choice([1.0, 0.75, 0.55]))
            unrecognized_ratio = float(rng.uniform(0.02, 0.22))
            ocr_match_confidence = float(rng.uniform(0.68, 0.96))
            target = (
                76.0
                + (protein_percent - 60.0) * 0.25
                + blend_transparency * 3.0
                - harmful_count * 4.5
                - artificial_sweetener_count * 2.8
                - artificial_color_count * 3.8
                - sugar_g * 1.6
                - spiking_prob * 15.0
                - unrecognized_ratio * 14.0
            )

        elif archetype == "sugary_artificial":
            protein_per_serving_g = float(rng.uniform(8.0, 20.0))
            serving_size_g = float(rng.uniform(45.0, 85.0))
            protein_percent = round((protein_per_serving_g / serving_size_g) * 100.0, 2)
            sugar_g = float(rng.uniform(7.0, 28.0))
            harmful_count = int(rng.integers(2, 6))
            banned_count = 0
            artificial_sweetener_count = int(rng.integers(1, 4))
            artificial_color_count = int(rng.integers(1, 4))
            spiking_prob = float(rng.uniform(0.10, 0.38))
            blend_transparency = float(rng.choice([1.0, 0.65]))
            unrecognized_ratio = float(rng.uniform(0.05, 0.28))
            ocr_match_confidence = float(rng.uniform(0.62, 0.94))
            target = (
                63.0
                + protein_percent * 0.15
                - max(0.0, sugar_g - 5.0) * 0.75
                - harmful_count * 2.4
                - artificial_sweetener_count * 1.6
                - artificial_color_count * 2.2
                - (1.0 - blend_transparency) * 8.0
                - unrecognized_ratio * 12.0
            )

        elif archetype == "amino_spiked":
            protein_per_serving_g = float(rng.uniform(16.0, 25.0))
            serving_size_g = float(rng.uniform(32.0, 42.0))
            protein_percent = round((protein_per_serving_g / serving_size_g) * 100.0, 2)
            sugar_g = float(rng.uniform(1.5, 6.0))
            harmful_count = int(rng.integers(2, 6))
            banned_count = 0
            artificial_sweetener_count = int(rng.integers(1, 3))
            artificial_color_count = int(rng.integers(0, 3))
            spiking_prob = float(rng.uniform(0.66, 0.99))
            blend_transparency = float(rng.choice([1.0, 0.45, 0.15]))
            unrecognized_ratio = float(rng.uniform(0.04, 0.25))
            ocr_match_confidence = float(rng.uniform(0.62, 0.95))
            target = (
                48.0
                - (spiking_prob - 0.60) * 32.0
                - harmful_count * 2.2
                - artificial_color_count * 2.0
                - (1.0 - blend_transparency) * 4.0
                - sugar_g * 0.9
            )

        elif archetype == "proprietary_hidden":
            protein_per_serving_g = float(rng.uniform(0.0, 16.0))
            serving_size_g = float(rng.uniform(8.0, 30.0))
            protein_percent = round((protein_per_serving_g / max(1.0, serving_size_g)) * 100.0, 2)
            sugar_g = float(rng.uniform(0.5, 6.5))
            harmful_count = int(rng.integers(1, 5))
            banned_count = 0
            artificial_sweetener_count = int(rng.integers(1, 3))
            artificial_color_count = int(rng.integers(0, 3))
            spiking_prob = float(rng.uniform(0.25, 0.60))
            blend_transparency = float(rng.uniform(0.05, 0.45))
            unrecognized_ratio = float(rng.uniform(0.10, 0.35))
            ocr_match_confidence = float(rng.uniform(0.55, 0.90))
            target = (
                56.0
                - (1.0 - blend_transparency) * 10.0
                - harmful_count * 2.5
                - artificial_color_count * 2.5
                - spiking_prob * 14.0
                - unrecognized_ratio * 12.0
            )

        else:  # banned_laced (0-20)
            protein_per_serving_g = float(rng.choice([0.0, rng.uniform(0.0, 20.0)]))
            serving_size_g = float(rng.uniform(6.0, 28.0))
            protein_percent = round((protein_per_serving_g / max(1.0, serving_size_g)) * 100.0, 2)
            sugar_g = float(rng.uniform(0.0, 4.0))
            harmful_count = int(rng.integers(1, 5))
            banned_count = int(rng.integers(1, 4))
            artificial_sweetener_count = int(rng.integers(0, 3))
            artificial_color_count = int(rng.integers(0, 3))
            spiking_prob = float(rng.uniform(0.05, 0.55))
            blend_transparency = float(rng.choice([1.0, 0.45, 0.15]))
            unrecognized_ratio = float(rng.uniform(0.0, 0.25))
            ocr_match_confidence = float(rng.uniform(0.65, 0.98))
            target = 18.0 - (banned_count - 1) * 4.5 - harmful_count * 1.1 - spiking_prob * 4.0

        noise = float(rng.normal(0.0, 0.85))
        final_score = float(np.clip(target + noise, 1.0, 96.0))
        if banned_count > 0:
            final_score = min(final_score, 20.0)
        elif spiking_prob >= 0.65:
            final_score = min(final_score, 45.0)

        rows.append({
            "harmful_count": harmful_count,
            "banned_count": banned_count,
            "artificial_sweetener_count": artificial_sweetener_count,
            "artificial_color_count": artificial_color_count,
            "sugar_g": round(sugar_g, 2),
            "protein_per_serving_g": round(protein_per_serving_g, 2),
            "protein_percent": protein_percent,
            "spiking_risk_probability": round(spiking_prob, 3),
            "blend_transparency": round(blend_transparency, 2),
            "unrecognized_ratio": round(unrecognized_ratio, 3),
            "ocr_match_confidence": round(ocr_match_confidence, 3),
            "score": round(final_score, 2),
        })

    df = pd.DataFrame(rows)
    csv_path = DATA_DIR / "scores.csv"
    df.to_csv(csv_path, index=False)
    print(f"[scores.csv] Wrote {len(df)} rows to {csv_path}")
    return csv_path


if __name__ == "__main__":
    build_ingredients_dataset()
    build_spiking_dataset(n_rows=2400)
    build_scores_dataset(n_rows=3000)
