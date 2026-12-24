/**
 * Traduction centralisee (FR par defaut, EN, AR avec mise en page de droite a gauche).
 * La langue est stockee dans le cookie `cc_lang` : lue cote serveur (rendu et SEO) et cote client (changement immediat).
 */
export const LANGS = ['fr', 'en', 'ar'] as const;
export type Lang = (typeof LANGS)[number];
export const isLang = (v: unknown): v is Lang => typeof v === 'string' && (LANGS as readonly string[]).includes(v);
export const dirOf = (l: Lang) => (l === 'ar' ? 'rtl' : 'ltr');
export const LANG_LABEL: Record<Lang, string> = { fr: 'Français', en: 'English', ar: 'العربية' };

export const SECTORS = ['cafes', 'restaurants', 'boulangeries', 'patisseries', 'fast-foods', 'coiffure', 'beaute', 'sport', 'laveries', 'boutiques', 'proximite'] as const;
export type Sector = (typeof SECTORS)[number];
export const SECTOR_ICON: Record<Sector, string> = {
  cafes: 'coffee', restaurants: 'utensils', boulangeries: 'croissant', patisseries: 'cake', 'fast-foods': 'sandwich', coiffure: 'scissors',
  beaute: 'sparkles', sport: 'dumbbell', laveries: 'washing', boutiques: 'shirt', proximite: 'shopping-bag',
};
export const SECTOR_COLORS: Record<Sector, [string, string]> = {
  cafes: ['#5B3A29', '#E45906'], restaurants: ['#0B5743', '#E45906'], boulangeries: ['#8A5A1F', '#F2B134'], patisseries: ['#9C2F5B', '#F6A5C0'],
  'fast-foods': ['#B42318', '#F2B134'], coiffure: ['#1F2937', '#E45906'], beaute: ['#7A3E8C', '#F3B6D6'], sport: ['#0E3B5C', '#22C55E'],
  laveries: ['#155E75', '#38BDF8'], boutiques: ['#111827', '#E45906'], proximite: ['#0B5743', '#F2B134'],
};

type SectorText = { name: string; title: string; intro: string; benefits: [string, string, string]; reward: string; threshold: number; how: string };

const fr = {
  nav: { home: 'Accueil', features: 'Fonctionnalités', pricing: 'Tarifs', demo: 'Démonstration', sectors: 'Secteurs', faq: 'FAQ', contact: 'Contact', help: 'Aide', myCards: 'Mes cartes', pro: 'Espace pro', login: 'Se connecter', start: 'Essayer gratuitement', language: 'Langue', menu: 'Menu' },
  footer: { tagline: 'La carte de fidélité digitale des commerces de proximité, en France, en Belgique et en Tunisie.', product: 'Produit', company: 'Entreprise', legal: 'Informations légales', cgu: 'Conditions générales', privacy: 'Confidentialité', mentions: 'Mentions légales', admin: 'Administration', rights: 'Tous droits réservés.' },
  home: {
    eyebrow: 'Carte de fidélité digitale', title: 'Fidélisez vos clients en un simple scan.',
    lead: 'Créez votre carte de fidélité digitale personnalisée, sans application à télécharger.',
    ctaTry: 'Essayer gratuitement', ctaDemo: 'Voir la démonstration', ctaPricing: 'Découvrir les tarifs', ctaContact: 'Contacter l’équipe',
    noApp: 'Aucune application à télécharger', fiveMin: 'Prêt en quelques minutes', secure: 'Données protégées',
    howTitle: 'Comment ça marche ?', how: [
      ['Le client scanne', 'Votre affiche porte un QR code : le client crée sa carte en quelques secondes avec son e-mail.'],
      ['Vous validez l’achat', 'À chaque passage, scannez sa carte et confirmez l’achat : le tampon s’ajoute instantanément.'],
      ['Le cadeau arrive', 'Le seuil atteint, le cadeau apparaît sur sa carte. Vous le validez à la caisse, une seule fois.'],
    ] as [string, string][],
    merchantTitle: 'Pour les commerçants', merchant: ['Un programme de fidélité prêt en quelques minutes', 'Une carte à vos couleurs, votre logo et vos icônes', 'Statistiques claires : visites, clients réguliers, cadeaux', 'Campagnes et coupons pour faire revenir vos clients', 'Gestion de l’équipe : chaque salarié a son accès'],
    clientTitle: 'Pour vos clients', client: ['Toutes leurs cartes au même endroit, dans le navigateur', 'Plus de carton oublié ou perdu', 'Le cadeau s’affiche dès qu’il est gagné', 'Ils choisissent les messages qu’ils reçoivent'],
    customTitle: 'Une carte qui vous ressemble', customText: 'Couleurs, police, forme et icône des tampons, image de fond, libellé du cadeau : l’éditeur visuel vous montre le résultat en temps réel, sans jamais toucher aux points déjà acquis.',
    statsTitle: 'Des chiffres utiles, pas des chiffres inventés', statsText: 'Clients actifs, taux de retour, heures d’affluence, cadeaux utilisés : chaque indicateur est calculé sur vos données réelles et sa définition est affichée.',
    marketingTitle: 'Faites revenir vos clients', marketingText: 'Messages de bienvenue, relance des clients inactifs, « plus qu’un passage » : des automatisations simples, envoyées uniquement aux clients qui l’ont accepté.',
    securityTitle: 'Sérieux et sécurisé', securityText: 'Chaque tampon est enregistré une seule fois, même en cas de double scan. Un cadeau ne peut être utilisé qu’une fois. Les données de vos clients ne sont jamais partagées avec un autre commerce.',
    plansTitle: 'Des offres simples', plansText: '3 mois ou 12 mois réglés d’avance, avec 7 jours gratuits et sans prélèvement automatique. Consultez les tarifs à jour.',
    finalTitle: 'Prêt à fidéliser vos clients ?', finalText: 'Créez votre carte de fidélité aujourd’hui et imprimez votre QR code.',
  },
  pricing: { title: 'Tarifs', lead: 'Des offres claires, sans engagement caché. Les prix sont affichés dans la devise de l’offre (EUR ou TND), sans conversion automatique.', monthly: 'Mensuel', yearly: 'Annuel', perMonth: '/ mois', perYear: '/ an', trial: 'jours d’essai gratuit', choose: 'Choisir cette offre', none: 'Les offres commerciales sont en cours de finalisation. Contactez-nous pour obtenir une proposition adaptée à votre commerce.', compare: 'Inclus dans toutes les offres', trialTitle: 'Période d’essai', trialText: 'Pendant l’essai, toutes les fonctionnalités sont disponibles. Aucun prélèvement automatique : le paiement se fait après accord, par virement ou autre moyen convenu.', quote: 'Demander un devis', included: ['Cartes clients illimitées', 'Éditeur visuel de carte', 'QR code et affiches à imprimer', 'Scanner sur téléphone', 'Statistiques', 'Campagnes et coupons', 'Comptes salariés', 'Support par ticket'] },
  demo: { title: 'Démonstration interactive', lead: 'Essayez Carte & Cadeaux sans créer de compte. Cette simulation fonctionne entièrement dans votre navigateur : aucune donnée n’est envoyée.', pick: 'Choisissez un exemple de commerce', client: 'Vue client', merchant: 'Vue commerçant', add: 'Valider un achat (+1 tampon)', redeem: 'Utiliser le cadeau', reset: 'Recommencer', log: 'Journal des opérations', empty: 'Aucune opération pour l’instant.', purchase: 'Achat validé', rewardWon: 'Cadeau gagné !', rewardUsed: 'Cadeau utilisé', note: 'Simulation isolée : rien n’est enregistré.', ctaTitle: 'Convaincu ?', ctaText: 'Créez votre vraie carte en quelques minutes.' },
  signup: { title: 'Créez votre espace commerçant', lead: 'Quelques informations suffisent. Vous pourrez ensuite personnaliser votre carte et imprimer votre QR code.', step1: 'Offre', step2: 'Votre compte', step3: 'Votre commerce', firstName: 'Prénom', lastName: 'Nom', email: 'Adresse e-mail professionnelle', phone: 'Téléphone', password: 'Mot de passe', business: 'Nom du commerce', category: 'Activité', country: 'Pays', city: 'Ville', url: 'Adresse de votre page', terms: 'J’accepte les conditions générales et la politique de confidentialité.', submit: 'Créer mon espace', next: 'Continuer', back: 'Retour', noPlan: 'Démarrer l’essai sans choisir d’offre', trialInfo: 'Période d’essai incluse. Aucun paiement demandé à l’inscription.', already: 'Déjà client ?' },
  sectors: { title: 'Une carte de fidélité pour chaque métier', lead: 'Découvrez comment Carte & Cadeaux s’adapte à votre activité.', see: 'Voir la page', example: 'Exemple de carte', how: 'Comment l’utiliser', benefits: 'Les avantages pour vous', cta: 'Créer ma carte' },
  faq: { title: 'Questions fréquentes', merchants: 'Commerçants', clients: 'Clients', still: 'Vous ne trouvez pas votre réponse ?', contact: 'Contactez-nous' },
  contact: { title: 'Contactez l’équipe', lead: 'Une question, une démonstration, un devis ? Nous vous répondons rapidement.', name: 'Nom', email: 'E-mail', company: 'Commerce / société', phone: 'Téléphone', topic: 'Sujet', message: 'Message', send: 'Envoyer', sent: 'Merci ! Votre message a bien été enregistré. Nous vous répondons rapidement.', topics: { demo: 'Demande de démonstration', sales: 'Offres et tarifs', support: 'Assistance', partnership: 'Partenariat', other: 'Autre' } },
  legal: { draft: 'Document en cours de validation par un professionnel du droit. La version applicable est celle publiée ici à la date de votre utilisation.', missing: 'Ce document est en cours de rédaction. Contactez-nous pour toute question.' },
  client: { myCards: 'Mes cartes', inbox: 'Messages', account: 'Mon compte', noCards: 'Vous n’avez pas encore de carte.', scanHint: 'Scannez l’affiche QR d’un commerce participant pour créer votre carte.', addCard: 'Ajouter cette carte', alreadyLogged: 'Vous êtes connecté : la carte sera ajoutée à votre compte, sans nouvelle inscription.', consent: 'J’accepte de recevoir les offres de ce commerce (désactivable à tout moment).' },
  common: { loading: 'Chargement…', error: 'Une erreur est survenue.', save: 'Enregistrer', cancel: 'Annuler', close: 'Fermer', yes: 'Oui', no: 'Non' },
  sector: {
    cafes: { name: 'Cafés', title: 'Carte de fidélité pour café', intro: 'Le café du matin est un rituel : récompensez-le. Un tampon par boisson, un café offert au bout du compte.', benefits: ['Vos habitués reviennent plus souvent', 'Validation en deux secondes au comptoir', 'Repérez vos heures de pointe'], reward: 'Un café offert', threshold: 10, how: 'Placez l’affiche près de la caisse. À chaque boisson payée, scannez la carte du client et validez.' },
    restaurants: { name: 'Restaurants', title: 'Carte de fidélité pour restaurant', intro: 'Transformez un bon repas en habitude. Récompensez les clients qui reviennent déjeuner ou dîner chez vous.', benefits: ['Fidélisez la clientèle du midi', 'Relancez les clients qui ne sont pas revenus', 'Un dessert ou un menu offert, à vous de choisir'], reward: 'Un dessert offert', threshold: 8, how: 'Le client scanne le QR sur la table ou à la caisse. Vous validez le repas au moment de l’addition.' },
    boulangeries: { name: 'Boulangeries', title: 'Carte de fidélité pour boulangerie', intro: 'Pain, viennoiseries : vos clients passent tous les jours. Remerciez-les simplement.', benefits: ['Idéal pour les achats quotidiens', 'Aucun carton à imprimer ni à tamponner', 'Rapide même en pleine affluence'], reward: 'Une baguette offerte', threshold: 10, how: 'Affiche en vitrine et sur le comptoir ; un tampon par passage avec achat.' },
    patisseries: { name: 'Pâtisseries', title: 'Carte de fidélité pour pâtisserie', intro: 'Faites de chaque gourmandise une étape vers une douceur offerte.', benefits: ['Valorisez vos créations', 'Relancez avant les fêtes', 'Une carte aussi élégante que vos vitrines'], reward: 'Une pâtisserie offerte', threshold: 8, how: 'Personnalisez la carte à vos couleurs et validez chaque achat en boutique.' },
    'fast-foods': { name: 'Fast-foods', title: 'Carte de fidélité pour fast-food et snack', intro: 'Vos clients reviennent souvent : donnez-leur une bonne raison de choisir votre enseigne.', benefits: ['Adapté aux passages rapides', 'Coupons promotionnels faciles à créer', 'Statistiques par heure de la journée'], reward: 'Un menu offert', threshold: 10, how: 'QR code sur le comptoir, validation à l’encaissement, cadeau utilisable une seule fois.' },
    coiffure: { name: 'Salons de coiffure', title: 'Carte de fidélité pour salon de coiffure', intro: 'Récompensez la fidélité de vos clientes et clients entre deux coupes.', benefits: ['Relance automatique après plusieurs semaines', 'Remise ou soin offert au choix', 'Suivi des visites par client'], reward: 'Un soin offert', threshold: 6, how: 'Après chaque prestation, scannez la carte et validez la visite.' },
    beaute: { name: 'Instituts de beauté', title: 'Carte de fidélité pour institut de beauté', intro: 'Créez une relation durable avec vos clientes grâce à une carte élégante et personnelle.', benefits: ['Une carte raffinée à votre image', 'Messages ciblés pour vos nouveautés', 'Consentement respecté'], reward: 'Un soin découverte offert', threshold: 6, how: 'Validez chaque soin ; la cliente voit sa progression sur son téléphone.' },
    sport: { name: 'Salles de sport', title: 'Carte de fidélité pour salle de sport', intro: 'Encouragez l’assiduité : chaque séance compte.', benefits: ['Motive vos adhérents à revenir', 'Relance des membres inactifs', 'Récompenses à votre choix'], reward: 'Une séance offerte', threshold: 10, how: 'Le membre présente sa carte à l’accueil ; un tampon par séance.' },
    laveries: { name: 'Laveries', title: 'Carte de fidélité pour laverie', intro: 'Remerciez les clients qui reviennent laver leur linge chez vous.', benefits: ['Simple pour des passages réguliers', 'Pas de carton qui s’abîme', 'Cycle offert au bout du compte'], reward: 'Un lavage offert', threshold: 10, how: 'QR code affiché près des machines ; validation par le personnel ou le gérant.' },
    boutiques: { name: 'Boutiques de vêtements', title: 'Carte de fidélité pour boutique de vêtements', intro: 'Fidélisez vos clientes et clients avec des avantages exclusifs.', benefits: ['Coupons pour les nouvelles collections', 'Ciblage des clients réguliers', 'Une carte à l’image de votre marque'], reward: '10 % offerts sur le prochain achat', threshold: 5, how: 'Un tampon par achat ; le cadeau est remis en caisse.' },
    proximite: { name: 'Commerces de proximité', title: 'Carte de fidélité pour commerce de proximité', intro: 'Épicerie, primeur, tabac-presse : valorisez la relation de quartier.', benefits: ['Fidélise la clientèle du quartier', 'Mise en place immédiate', 'Aucune application à installer'], reward: 'Un bon d’achat offert', threshold: 10, how: 'Affichez le QR code à l’entrée et validez chaque passage avec achat.' },
  } as Record<Sector, SectorText>,
  faqItems: {
    merchants: [
      ['Mes clients doivent-ils installer une application ?', 'Non. La carte s’ouvre dans le navigateur du téléphone. Le client peut l’ajouter à son écran d’accueil s’il le souhaite.'],
      ['Comment ajouter un tampon ?', 'Ouvrez le scanner dans votre espace pro, scannez la carte du client puis confirmez l’achat. Un simple scan n’ajoute jamais de tampon sans votre confirmation.'],
      ['Et si le téléphone du client ne passe pas ?', 'Chaque carte possède un code de secours à 10 caractères que vous pouvez saisir à la main.'],
      ['Puis-je modifier le nombre de tampons ?', 'Oui, librement avant l’ouverture du programme. Ensuite, le seuil est verrouillé pour protéger les droits déjà acquis par vos clients.'],
      ['Mes salariés ont-ils un accès ?', 'Oui. Chaque salarié a son propre accès, limité au scanner et à l’historique. Vous pouvez le révoquer à tout moment.'],
      ['Comment se passe le paiement ?', 'Aucun prélèvement automatique. Après la période d’essai, le paiement est convenu avec l’équipe (virement, espèces, chèque…) et enregistré dans votre espace.'],
      ['Quelles sont les formules et comment payer ?', 'Deux durées réglées d’avance : 3 mois ou 12 mois (douze mois d’accès pour le prix de dix, soit deux mois offerts). 7 jours gratuits à l’ouverture de votre programme, sans prélèvement automatique. Pour régler ou renouveler, contactez-nous sur WhatsApp au +216 53 506 014 : nous vous indiquerons la marche à suivre selon votre pays. Aucun paiement ne s’effectue sur le site.'],
      ['Que deviennent les données si je suspends mon abonnement ?', 'Elles sont conservées : cartes, tampons et cadeaux restent intacts et réapparaissent à la réactivation.'],
    ] as [string, string][],
    clients: [
      ['Comment créer ma carte ?', 'Scannez l’affiche du commerce, puis créez votre compte avec votre e-mail et un mot de passe. Votre carte démarre à zéro tampon.'],
      ['J’ai déjà un compte, dois-je m’inscrire à nouveau ?', 'Non. Connectez-vous : la carte du nouveau commerce s’ajoute à vos autres cartes.'],
      ['Comment utiliser mon cadeau ?', 'Présentez votre carte au commerçant : il valide le cadeau, qui ne peut être utilisé qu’une seule fois.'],
      ['Vais-je recevoir de la publicité ?', 'Uniquement si vous l’acceptez, commerce par commerce, et vous pouvez vous désinscrire en un clic.'],
      ['Comment supprimer mes données ?', 'Depuis « Mon compte », exportez vos données ou demandez leur suppression.'],
    ] as [string, string][],
  },
};

type Dict = typeof fr;

const en: Dict = {
  nav: { home: 'Home', features: 'Features', pricing: 'Pricing', demo: 'Demo', sectors: 'Industries', faq: 'FAQ', contact: 'Contact', help: 'Help', myCards: 'My cards', pro: 'Business login', login: 'Log in', start: 'Start free trial', language: 'Language', menu: 'Menu' },
  footer: { tagline: 'The digital loyalty card for local businesses in France, Belgium and Tunisia.', product: 'Product', company: 'Company', legal: 'Legal', cgu: 'Terms of service', privacy: 'Privacy', mentions: 'Legal notice', admin: 'Administration', rights: 'All rights reserved.' },
  home: {
    eyebrow: 'Digital loyalty card', title: 'Build customer loyalty with a single scan.',
    lead: 'Create your personalised digital loyalty card, with no app to download.',
    ctaTry: 'Start free trial', ctaDemo: 'See the demo', ctaPricing: 'See pricing', ctaContact: 'Contact us',
    noApp: 'No app to download', fiveMin: 'Ready in minutes', secure: 'Data protected',
    howTitle: 'How does it work?', how: [
      ['The customer scans', 'Your poster shows a QR code: customers create their card in seconds with their email.'],
      ['You confirm the purchase', 'At each visit, scan their card and confirm the purchase: the stamp is added instantly.'],
      ['The reward appears', 'Once the goal is reached, the reward shows up on their card. You redeem it at checkout, only once.'],
    ],
    merchantTitle: 'For businesses', merchant: ['A loyalty programme ready in minutes', 'A card with your colours, logo and icons', 'Clear statistics: visits, regulars, rewards', 'Campaigns and coupons to bring customers back', 'Team management: each employee has their own access'],
    clientTitle: 'For your customers', client: ['All their cards in one place, in the browser', 'No more forgotten paper cards', 'Rewards appear as soon as they are earned', 'They choose which messages they receive'],
    customTitle: 'A card that looks like you', customText: 'Colours, font, stamp shape and icon, background image, reward label: the visual editor shows the result live, without ever touching points already earned.',
    statsTitle: 'Useful figures, never made-up ones', statsText: 'Active customers, return rate, peak hours, redeemed rewards: every indicator is computed from your real data and its definition is shown.',
    marketingTitle: 'Bring customers back', marketingText: 'Welcome messages, win-back of inactive customers, “one more visit”: simple automations, sent only to customers who agreed.',
    securityTitle: 'Reliable and secure', securityText: 'Each stamp is recorded exactly once, even if scanned twice. A reward can only be used once. Your customers’ data is never shared with another business.',
    plansTitle: 'Simple plans', plansText: '3 or 12 months paid in advance, with 7 free days and no automatic charge. See current pricing.',
    finalTitle: 'Ready to reward your customers?', finalText: 'Create your loyalty card today and print your QR code.',
  },
  pricing: { title: 'Pricing', lead: 'Clear plans with no hidden commitment. Prices are shown in the plan currency (EUR or TND), with no automatic conversion.', monthly: 'Monthly', yearly: 'Yearly', perMonth: '/ month', perYear: '/ year', trial: 'day free trial', choose: 'Choose this plan', none: 'Our commercial plans are being finalised. Contact us for a proposal tailored to your business.', compare: 'Included in every plan', trialTitle: 'Trial period', trialText: 'All features are available during the trial. No automatic charge: payment is made after agreement, by bank transfer or another agreed method.', quote: 'Request a quote', included: ['Unlimited customer cards', 'Visual card editor', 'Printable QR code and posters', 'Phone scanner', 'Statistics', 'Campaigns and coupons', 'Employee accounts', 'Ticket support'] },
  demo: { title: 'Interactive demo', lead: 'Try Carte & Cadeaux without an account. This simulation runs entirely in your browser: no data is sent.', pick: 'Pick a sample business', client: 'Customer view', merchant: 'Business view', add: 'Confirm a purchase (+1 stamp)', redeem: 'Redeem the reward', reset: 'Start again', log: 'Operations log', empty: 'No operations yet.', purchase: 'Purchase confirmed', rewardWon: 'Reward earned!', rewardUsed: 'Reward redeemed', note: 'Isolated simulation: nothing is saved.', ctaTitle: 'Convinced?', ctaText: 'Create your real card in a few minutes.' },
  signup: { title: 'Create your business space', lead: 'A few details are enough. You can then customise your card and print your QR code.', step1: 'Plan', step2: 'Your account', step3: 'Your business', firstName: 'First name', lastName: 'Last name', email: 'Business email', phone: 'Phone', password: 'Password', business: 'Business name', category: 'Activity', country: 'Country', city: 'City', url: 'Your page address', terms: 'I accept the terms of service and the privacy policy.', submit: 'Create my space', next: 'Continue', back: 'Back', noPlan: 'Start the trial without choosing a plan', trialInfo: 'Trial included. No payment required at sign-up.', already: 'Already a customer?' },
  sectors: { title: 'A loyalty card for every trade', lead: 'See how Carte & Cadeaux adapts to your business.', see: 'View page', example: 'Sample card', how: 'How to use it', benefits: 'Benefits for you', cta: 'Create my card' },
  faq: { title: 'Frequently asked questions', merchants: 'Businesses', clients: 'Customers', still: 'Can’t find your answer?', contact: 'Contact us' },
  contact: { title: 'Contact the team', lead: 'A question, a demo, a quote? We reply quickly.', name: 'Name', email: 'Email', company: 'Business / company', phone: 'Phone', topic: 'Topic', message: 'Message', send: 'Send', sent: 'Thank you! Your message has been received. We will reply shortly.', topics: { demo: 'Demo request', sales: 'Plans and pricing', support: 'Support', partnership: 'Partnership', other: 'Other' } },
  legal: { draft: 'This document is being reviewed by a legal professional. The applicable version is the one published here on the date of use.', missing: 'This document is being drafted. Contact us with any question.' },
  client: { myCards: 'My cards', inbox: 'Messages', account: 'My account', noCards: 'You don’t have a card yet.', scanHint: 'Scan the QR poster of a participating business to create your card.', addCard: 'Add this card', alreadyLogged: 'You are logged in: the card will be added to your account, no new sign-up needed.', consent: 'I agree to receive offers from this business (can be turned off at any time).' },
  common: { loading: 'Loading…', error: 'Something went wrong.', save: 'Save', cancel: 'Cancel', close: 'Close', yes: 'Yes', no: 'No' },
  sector: {
    cafes: { name: 'Cafés', title: 'Loyalty card for cafés', intro: 'Morning coffee is a ritual: reward it. One stamp per drink, a free coffee at the end.', benefits: ['Regulars come back more often', 'Two-second validation at the counter', 'Spot your peak hours'], reward: 'A free coffee', threshold: 10, how: 'Place the poster near the till. For each paid drink, scan the card and confirm.' },
    restaurants: { name: 'Restaurants', title: 'Loyalty card for restaurants', intro: 'Turn a good meal into a habit. Reward customers who come back for lunch or dinner.', benefits: ['Build a loyal lunch crowd', 'Win back customers who stopped coming', 'Free dessert or menu, your choice'], reward: 'A free dessert', threshold: 8, how: 'Customers scan the QR at the table or till. You confirm the meal when paying.' },
    boulangeries: { name: 'Bakeries', title: 'Loyalty card for bakeries', intro: 'Bread and pastries: your customers come every day. Thank them simply.', benefits: ['Perfect for daily purchases', 'No paper card to print or stamp', 'Fast even at rush hour'], reward: 'A free baguette', threshold: 10, how: 'Poster in the window and on the counter; one stamp per visit with purchase.' },
    patisseries: { name: 'Pastry shops', title: 'Loyalty card for pastry shops', intro: 'Make every treat a step towards a free one.', benefits: ['Showcase your creations', 'Reach out before holidays', 'A card as elegant as your window'], reward: 'A free pastry', threshold: 8, how: 'Customise the card in your colours and confirm each purchase in store.' },
    'fast-foods': { name: 'Fast food', title: 'Loyalty card for fast food and snack bars', intro: 'Your customers come often: give them a good reason to choose you.', benefits: ['Built for quick visits', 'Promo coupons in a few clicks', 'Statistics by hour of day'], reward: 'A free meal', threshold: 10, how: 'QR on the counter, confirmation at checkout, single-use reward.' },
    coiffure: { name: 'Hair salons', title: 'Loyalty card for hair salons', intro: 'Reward your clients’ loyalty between two haircuts.', benefits: ['Automatic reminder after a few weeks', 'Discount or free treatment', 'Visit history per client'], reward: 'A free treatment', threshold: 6, how: 'After each service, scan the card and confirm the visit.' },
    beaute: { name: 'Beauty salons', title: 'Loyalty card for beauty salons', intro: 'Build lasting relationships with an elegant, personal card.', benefits: ['A refined card in your image', 'Targeted messages for what’s new', 'Consent respected'], reward: 'A free discovery treatment', threshold: 6, how: 'Confirm each treatment; clients see their progress on their phone.' },
    sport: { name: 'Gyms', title: 'Loyalty card for gyms', intro: 'Encourage attendance: every session counts.', benefits: ['Motivates members to return', 'Win back inactive members', 'Rewards of your choice'], reward: 'A free session', threshold: 10, how: 'Members show their card at reception; one stamp per session.' },
    laveries: { name: 'Laundromats', title: 'Loyalty card for laundromats', intro: 'Thank customers who come back to wash with you.', benefits: ['Simple for regular visits', 'No worn-out paper card', 'Free wash at the end'], reward: 'A free wash', threshold: 10, how: 'QR displayed near the machines; confirmed by staff.' },
    boutiques: { name: 'Clothing stores', title: 'Loyalty card for clothing stores', intro: 'Keep customers with exclusive perks.', benefits: ['Coupons for new collections', 'Target your regulars', 'A card that matches your brand'], reward: '10% off the next purchase', threshold: 5, how: 'One stamp per purchase; reward given at checkout.' },
    proximite: { name: 'Local shops', title: 'Loyalty card for local shops', intro: 'Grocery, greengrocer, newsagent: celebrate neighbourhood relationships.', benefits: ['Keeps local customers loyal', 'Up and running immediately', 'No app to install'], reward: 'A free voucher', threshold: 10, how: 'Display the QR at the entrance and confirm each visit with purchase.' },
  },
  faqItems: {
    merchants: [
      ['Do my customers need to install an app?', 'No. The card opens in the phone’s browser. Customers can add it to their home screen if they wish.'],
      ['How do I add a stamp?', 'Open the scanner in your business space, scan the customer’s card, then confirm the purchase. A scan alone never adds a stamp without your confirmation.'],
      ['What if the customer’s phone can’t be scanned?', 'Each card has a 10-character backup code you can type in.'],
      ['Can I change the number of stamps?', 'Yes, freely before the programme opens. After that the goal is locked to protect rights already earned by customers.'],
      ['Do my employees get access?', 'Yes. Each employee has their own access, limited to the scanner and history. You can revoke it at any time.'],
      ['How does payment work?', 'No automatic charge. After the trial, payment is agreed with the team (transfer, cash, cheque…) and recorded in your space.'],
      ['What are the plans and how do I pay?', 'Two durations paid in advance: 3 months or 12 months (twelve months of access for the price of ten, i.e. two months free). 7 free days once your programme opens, no automatic charge. To pay or renew, contact us on WhatsApp at +216 53 506 014: we will tell you how to proceed according to your country. No payment is made on the website.'],
      ['What happens to data if I suspend my subscription?', 'It is kept: cards, stamps and rewards stay intact and come back on reactivation.'],
    ],
    clients: [
      ['How do I create my card?', 'Scan the business poster, then create your account with your email and a password. Your card starts at zero stamps.'],
      ['I already have an account, do I sign up again?', 'No. Log in: the new business card is added to your other cards.'],
      ['How do I use my reward?', 'Show your card to the business: they confirm the reward, which can only be used once.'],
      ['Will I receive advertising?', 'Only if you agree, business by business, and you can unsubscribe in one click.'],
      ['How do I delete my data?', 'From “My account”, export your data or request its deletion.'],
    ],
  },
};

const ar: Dict = {
  nav: { home: 'الرئيسية', features: 'المزايا', pricing: 'الأسعار', demo: 'عرض تجريبي', sectors: 'القطاعات', faq: 'الأسئلة الشائعة', contact: 'اتصل بنا', help: 'مساعدة', myCards: 'بطاقاتي', pro: 'فضاء المهنيين', login: 'تسجيل الدخول', start: 'جرّب مجانًا', language: 'اللغة', menu: 'القائمة' },
  footer: { tagline: 'بطاقة الولاء الرقمية للمحلات التجارية القريبة في فرنسا وبلجيكا وتونس.', product: 'المنتج', company: 'الشركة', legal: 'معلومات قانونية', cgu: 'الشروط العامة', privacy: 'الخصوصية', mentions: 'البيانات القانونية', admin: 'الإدارة', rights: 'جميع الحقوق محفوظة.' },
  home: {
    eyebrow: 'بطاقة ولاء رقمية', title: 'حافظ على وفاء زبائنك بمسح واحد.',
    lead: 'أنشئ بطاقة ولائك الرقمية المخصّصة، دون أي تطبيق للتحميل.',
    ctaTry: 'جرّب مجانًا', ctaDemo: 'شاهد العرض التجريبي', ctaPricing: 'اكتشف الأسعار', ctaContact: 'تواصل مع الفريق',
    noApp: 'لا حاجة لأي تطبيق', fiveMin: 'جاهز في دقائق', secure: 'بيانات محمية',
    howTitle: 'كيف يعمل؟', how: [
      ['الزبون يمسح الرمز', 'ملصقك يحمل رمز QR: ينشئ الزبون بطاقته في ثوانٍ ببريده الإلكتروني.'],
      ['أنت تؤكد الشراء', 'في كل زيارة، امسح بطاقته وأكّد الشراء: يُضاف الطابع فورًا.'],
      ['الهدية تظهر', 'عند بلوغ الهدف، تظهر الهدية في بطاقته. تصادق عليها عند الدفع مرة واحدة فقط.'],
    ],
    merchantTitle: 'للتجار', merchant: ['برنامج ولاء جاهز في دقائق', 'بطاقة بألوانك وشعارك وأيقوناتك', 'إحصاءات واضحة: الزيارات، الزبائن الدائمون، الهدايا', 'حملات وقسائم لإعادة الزبائن', 'إدارة الفريق: لكل موظف حسابه'],
    clientTitle: 'لزبائنك', client: ['كل بطاقاتهم في مكان واحد داخل المتصفح', 'لا مزيد من البطاقات الورقية المنسية', 'تظهر الهدية فور كسبها', 'يختارون الرسائل التي يتلقونها'],
    customTitle: 'بطاقة تشبهك', customText: 'الألوان والخط وشكل الطابع وأيقونته وصورة الخلفية واسم الهدية: يعرض المحرر المرئي النتيجة مباشرة دون المساس بالنقاط المكتسبة.',
    statsTitle: 'أرقام مفيدة وحقيقية', statsText: 'الزبائن النشطون، معدل العودة، ساعات الذروة، الهدايا المستعملة: كل مؤشر محسوب من بياناتك الفعلية مع تعريفه.',
    marketingTitle: 'أعد زبائنك إليك', marketingText: 'رسائل ترحيب، تذكير الزبائن غير النشطين، «تبقّت زيارة واحدة»: أتمتة بسيطة تُرسل فقط لمن وافق.',
    securityTitle: 'موثوق وآمن', securityText: 'يُسجَّل كل طابع مرة واحدة فقط حتى عند المسح المزدوج. لا تُستعمل الهدية إلا مرة واحدة. لا تُشارك بيانات زبائنك مع أي محل آخر.',
    plansTitle: 'عروض بسيطة', plansText: '3 أو 12 شهرًا تُدفع مسبقًا، مع 7 أيام مجانية ودون اقتطاع تلقائي. اطّلع على الأسعار المحدّثة.',
    finalTitle: 'مستعد لمكافأة زبائنك؟', finalText: 'أنشئ بطاقة الولاء اليوم واطبع رمز QR الخاص بك.',
  },
  pricing: { title: 'الأسعار', lead: 'عروض واضحة دون التزامات خفية. تُعرض الأسعار بعملة العرض (يورو أو دينار تونسي) دون تحويل تلقائي.', monthly: 'شهري', yearly: 'سنوي', perMonth: '/ شهر', perYear: '/ سنة', trial: 'يوم تجربة مجانية', choose: 'اختر هذا العرض', none: 'العروض التجارية قيد الإعداد. تواصل معنا للحصول على عرض يناسب محلك.', compare: 'مضمَّن في كل العروض', trialTitle: 'الفترة التجريبية', trialText: 'كل المزايا متاحة خلال التجربة. لا اقتطاع تلقائي: يتم الدفع بعد الاتفاق، بتحويل بنكي أو وسيلة أخرى متفق عليها.', quote: 'اطلب عرض سعر', included: ['بطاقات زبائن غير محدودة', 'محرر بطاقات مرئي', 'رمز QR وملصقات للطباعة', 'ماسح عبر الهاتف', 'إحصاءات', 'حملات وقسائم', 'حسابات للموظفين', 'دعم عبر التذاكر'] },
  demo: { title: 'عرض تفاعلي', lead: 'جرّب «كارت إي كادو» دون إنشاء حساب. تعمل هذه المحاكاة كليًا في متصفحك: لا تُرسل أي بيانات.', pick: 'اختر نموذج محل', client: 'واجهة الزبون', merchant: 'واجهة التاجر', add: 'تأكيد شراء (+1 طابع)', redeem: 'استعمال الهدية', reset: 'إعادة البدء', log: 'سجل العمليات', empty: 'لا توجد عمليات بعد.', purchase: 'تم تأكيد الشراء', rewardWon: 'ربحت هدية!', rewardUsed: 'تم استعمال الهدية', note: 'محاكاة معزولة: لا يُحفظ أي شيء.', ctaTitle: 'هل اقتنعت؟', ctaText: 'أنشئ بطاقتك الحقيقية في دقائق.' },
  signup: { title: 'أنشئ فضاءك التجاري', lead: 'بعض المعلومات تكفي. يمكنك بعدها تخصيص بطاقتك وطباعة رمز QR.', step1: 'العرض', step2: 'حسابك', step3: 'محلك', firstName: 'الاسم', lastName: 'اللقب', email: 'البريد الإلكتروني المهني', phone: 'الهاتف', password: 'كلمة المرور', business: 'اسم المحل', category: 'النشاط', country: 'البلد', city: 'المدينة', url: 'عنوان صفحتك', terms: 'أوافق على الشروط العامة وسياسة الخصوصية.', submit: 'إنشاء فضائي', next: 'متابعة', back: 'رجوع', noPlan: 'بدء التجربة دون اختيار عرض', trialInfo: 'فترة تجريبية مشمولة. لا دفع عند التسجيل.', already: 'زبون بالفعل؟' },
  sectors: { title: 'بطاقة ولاء لكل نشاط', lead: 'اكتشف كيف يتأقلم «كارت إي كادو» مع نشاطك.', see: 'عرض الصفحة', example: 'نموذج بطاقة', how: 'طريقة الاستعمال', benefits: 'المزايا لك', cta: 'أنشئ بطاقتي' },
  faq: { title: 'الأسئلة الشائعة', merchants: 'التجار', clients: 'الزبائن', still: 'لم تجد إجابتك؟', contact: 'تواصل معنا' },
  contact: { title: 'تواصل مع الفريق', lead: 'سؤال، عرض تجريبي، عرض سعر؟ نرد عليك بسرعة.', name: 'الاسم', email: 'البريد الإلكتروني', company: 'المحل / الشركة', phone: 'الهاتف', topic: 'الموضوع', message: 'الرسالة', send: 'إرسال', sent: 'شكرًا! تم تسجيل رسالتك وسنرد عليك قريبًا.', topics: { demo: 'طلب عرض تجريبي', sales: 'العروض والأسعار', support: 'مساعدة', partnership: 'شراكة', other: 'أخرى' } },
  legal: { draft: 'هذه الوثيقة قيد المراجعة من قبل مختص قانوني. النسخة المعمول بها هي المنشورة هنا في تاريخ الاستعمال.', missing: 'هذه الوثيقة قيد التحرير. تواصل معنا لأي سؤال.' },
  client: { myCards: 'بطاقاتي', inbox: 'الرسائل', account: 'حسابي', noCards: 'ليست لديك بطاقة بعد.', scanHint: 'امسح ملصق QR لمحل مشارك لإنشاء بطاقتك.', addCard: 'إضافة هذه البطاقة', alreadyLogged: 'أنت متصل: ستُضاف البطاقة إلى حسابك دون تسجيل جديد.', consent: 'أوافق على تلقي عروض هذا المحل (يمكن إلغاؤها في أي وقت).' },
  common: { loading: 'جارٍ التحميل…', error: 'حدث خطأ.', save: 'حفظ', cancel: 'إلغاء', close: 'إغلاق', yes: 'نعم', no: 'لا' },
  sector: {
    cafes: { name: 'المقاهي', title: 'بطاقة ولاء للمقاهي', intro: 'قهوة الصباح طقس يومي: كافئه. طابع لكل مشروب وقهوة مجانية في النهاية.', benefits: ['زبائنك الدائمون يعودون أكثر', 'مصادقة في ثانيتين عند الكونتوار', 'اكتشف ساعات الذروة'], reward: 'قهوة مجانية', threshold: 10, how: 'ضع الملصق قرب الصندوق. عند كل مشروب مدفوع، امسح البطاقة وأكّد.' },
    restaurants: { name: 'المطاعم', title: 'بطاقة ولاء للمطاعم', intro: 'اجعل الوجبة الجيدة عادة. كافئ الزبائن الذين يعودون للغداء أو العشاء.', benefits: ['كسب زبائن الغداء', 'استرجاع الزبائن الذين انقطعوا', 'تحلية أو وجبة مجانية حسب اختيارك'], reward: 'تحلية مجانية', threshold: 8, how: 'يمسح الزبون الرمز على الطاولة أو عند الصندوق وتؤكد الوجبة عند الدفع.' },
    boulangeries: { name: 'المخابز', title: 'بطاقة ولاء للمخابز', intro: 'خبز ومعجنات: زبائنك يأتون كل يوم. اشكرهم ببساطة.', benefits: ['مثالية للمشتريات اليومية', 'لا بطاقات ورقية للطباعة', 'سريعة حتى في وقت الذروة'], reward: 'خبزة مجانية', threshold: 10, how: 'ملصق في الواجهة وعلى الكونتوار؛ طابع لكل زيارة مع شراء.' },
    patisseries: { name: 'محلات الحلويات', title: 'بطاقة ولاء لمحلات الحلويات', intro: 'اجعل كل حلوى خطوة نحو حلوى مجانية.', benefits: ['ثمّن إبداعاتك', 'تواصل قبل الأعياد', 'بطاقة أنيقة مثل واجهتك'], reward: 'قطعة حلوى مجانية', threshold: 8, how: 'خصّص البطاقة بألوانك وأكّد كل شراء في المحل.' },
    'fast-foods': { name: 'الأكلات السريعة', title: 'بطاقة ولاء للأكلات السريعة', intro: 'زبائنك يأتون كثيرًا: امنحهم سببًا لاختيارك.', benefits: ['مناسبة للزيارات السريعة', 'قسائم ترويجية بنقرات قليلة', 'إحصاءات حسب ساعات اليوم'], reward: 'وجبة مجانية', threshold: 10, how: 'رمز على الكونتوار، تأكيد عند الدفع، هدية تُستعمل مرة واحدة.' },
    coiffure: { name: 'صالونات الحلاقة', title: 'بطاقة ولاء لصالونات الحلاقة', intro: 'كافئ وفاء زبائنك بين قصّتين.', benefits: ['تذكير تلقائي بعد بضعة أسابيع', 'تخفيض أو عناية مجانية', 'متابعة الزيارات لكل زبون'], reward: 'عناية مجانية', threshold: 6, how: 'بعد كل خدمة امسح البطاقة وأكّد الزيارة.' },
    beaute: { name: 'مراكز التجميل', title: 'بطاقة ولاء لمراكز التجميل', intro: 'ابنِ علاقة دائمة مع زبوناتك ببطاقة أنيقة وشخصية.', benefits: ['بطاقة راقية تعكس صورتك', 'رسائل موجّهة لجديدك', 'احترام الموافقة'], reward: 'عناية تجريبية مجانية', threshold: 6, how: 'أكّد كل عناية؛ ترى الزبونة تقدمها على هاتفها.' },
    sport: { name: 'قاعات الرياضة', title: 'بطاقة ولاء لقاعات الرياضة', intro: 'شجّع المواظبة: كل حصة لها قيمتها.', benefits: ['تحفيز المشتركين على العودة', 'استرجاع الأعضاء غير النشطين', 'مكافآت حسب اختيارك'], reward: 'حصة مجانية', threshold: 10, how: 'يقدّم العضو بطاقته في الاستقبال؛ طابع لكل حصة.' },
    laveries: { name: 'المغاسل', title: 'بطاقة ولاء للمغاسل', intro: 'اشكر الزبائن الذين يعودون لغسل ملابسهم عندك.', benefits: ['بسيطة للزيارات المنتظمة', 'لا بطاقة ورقية تتلف', 'غسلة مجانية في النهاية'], reward: 'غسلة مجانية', threshold: 10, how: 'رمز معروض قرب الآلات؛ يؤكده العاملون.' },
    boutiques: { name: 'محلات الملابس', title: 'بطاقة ولاء لمحلات الملابس', intro: 'حافظ على زبائنك بمزايا حصرية.', benefits: ['قسائم للمجموعات الجديدة', 'استهداف الزبائن الدائمين', 'بطاقة على صورة علامتك'], reward: 'تخفيض 10٪ على الشراء القادم', threshold: 5, how: 'طابع لكل شراء؛ تُقدَّم الهدية عند الصندوق.' },
    proximite: { name: 'محلات الحي', title: 'بطاقة ولاء لمحلات الحي', intro: 'بقالة، خضّار، أكشاك: ثمّن علاقة الحي.', benefits: ['يحافظ على زبائن الحي', 'تشغيل فوري', 'دون تطبيق للتحميل'], reward: 'قسيمة شراء مجانية', threshold: 10, how: 'اعرض الرمز عند المدخل وأكّد كل زيارة مع شراء.' },
  },
  faqItems: {
    merchants: [
      ['هل يجب على زبائني تحميل تطبيق؟', 'لا. تُفتح البطاقة في متصفح الهاتف، ويمكن للزبون إضافتها إلى الشاشة الرئيسية إن أراد.'],
      ['كيف أضيف طابعًا؟', 'افتح الماسح في فضائك المهني، امسح بطاقة الزبون ثم أكّد الشراء. المسح وحده لا يضيف طابعًا دون تأكيدك.'],
      ['ماذا لو تعذّر مسح هاتف الزبون؟', 'لكل بطاقة رمز احتياطي من 10 أحرف يمكنك إدخاله يدويًا.'],
      ['هل يمكنني تغيير عدد الطوابع؟', 'نعم بحرية قبل فتح البرنامج. بعدها يُقفل الهدف لحماية حقوق الزبائن المكتسبة.'],
      ['هل لموظفيّ حساب؟', 'نعم، لكل موظف حسابه الخاص محدود بالماسح والسجل، ويمكنك إلغاؤه في أي وقت.'],
      ['كيف يتم الدفع؟', 'لا اقتطاع تلقائي. بعد التجربة يُتفق على الدفع مع الفريق (تحويل، نقدًا، صك…) ويُسجّل في فضائك.'],
      ['ما هي الصيغ وكيف أسدّد؟', 'مدتان تُدفعان مسبقًا: 3 أشهر أو 12 شهرًا (اثنا عشر شهرًا بسعر عشرة، أي شهران مجانيان). 7 أيام مجانية عند فتح برنامجك ودون اقتطاع تلقائي. للتسديد أو التجديد، تواصل معنا عبر واتساب على الرقم +216 53 506 014 وسنرشدك إلى الخطوات حسب بلدك. لا يتم أي دفع على الموقع.'],
      ['ماذا يحدث للبيانات إن علّقت اشتراكي؟', 'تُحفظ كما هي: البطاقات والطوابع والهدايا تبقى سليمة وتعود عند إعادة التفعيل.'],
    ],
    clients: [
      ['كيف أنشئ بطاقتي؟', 'امسح ملصق المحل ثم أنشئ حسابك ببريدك وكلمة مرور. تبدأ بطاقتك من صفر طابع.'],
      ['لدي حساب، هل أسجّل من جديد؟', 'لا. سجّل الدخول وستُضاف بطاقة المحل الجديد إلى بطاقاتك.'],
      ['كيف أستعمل هديتي؟', 'قدّم بطاقتك للتاجر ليصادق على الهدية، ولا تُستعمل إلا مرة واحدة.'],
      ['هل سأتلقى إشهارًا؟', 'فقط إن وافقت، محلًا بمحل، ويمكنك إلغاء الاشتراك بنقرة.'],
      ['كيف أحذف بياناتي؟', 'من «حسابي» صدّر بياناتك أو اطلب حذفها.'],
    ],
  },
};

export const DICTS: Record<Lang, Dict> = { fr, en, ar };
export type { Dict };
