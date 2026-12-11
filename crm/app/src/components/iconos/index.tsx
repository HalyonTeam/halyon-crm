/**
 * CV-110 · el traductor único de íconos. Toda la app importa los íconos de acá
 * con los nombres de Lucide; acá cada uno se dibuja con Hugeicons (stroke
 * rounded, gratis y MIT), más redondeados y con el trazo fino de las
 * referencias. Lo que no tiene equivalente sigue saliendo de Lucide (el
 * `export *` de abajo: lo definido acá con el mismo nombre le gana).
 * Para volver a Lucide, o probar otro juego, se cambia este archivo solo.
 */
import { forwardRef } from 'react';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import type { LucideIcon, LucideProps } from 'lucide-react';
import {
  Activity01Icon,
  Add01Icon,
  AddSquareIcon,
  AiChat02Icon,
  Alert02Icon,
  AlertCircleIcon,
  Archive02Icon,
  ArchiveRestoreIcon,
  ArrowDataTransferHorizontalIcon,
  ArrowDown01Icon,
  ArrowDownRight01Icon,
  ArrowLeft01Icon,
  ArrowLeft02Icon,
  ArrowRight01Icon,
  ArrowRight02Icon,
  ArrowTurnBackwardIcon,
  ArrowTurnForwardIcon,
  ArrowUp01Icon,
  ArrowUp02Icon,
  ArrowUpRight01Icon,
  AtIcon,
  Attachment01Icon,
  Award01Icon,
  BatteryFullIcon,
  BedDoubleIcon,
  Book02Icon,
  BubbleChatIcon,
  Building03Icon,
  Calendar02Icon,
  Calendar03Icon,
  CalendarAdd01Icon,
  CalendarBlockIcon,
  CalendarCheckIn01Icon,
  CalendarCheckOut01Icon,
  CalendarRemove01Icon,
  Call02Icon,
  Camera01Icon,
  Cancel01Icon,
  CancelCircleIcon,
  ChartColumnIcon,
  Chatting01Icon,
  CheckListIcon,
  CheckmarkCircle02Icon,
  CheckmarkSquare02Icon,
  CircleIcon,
  Clock01Icon,
  Clock04Icon,
  CloudAngledRainIcon,
  CloudAngledRainZapIcon,
  CloudFogIcon,
  CloudIcon,
  CloudSnowIcon,
  Compass01Icon,
  ComputerIcon,
  Copy01Icon,
  CreditCardIcon,
  CrownIcon,
  CustomerSupportIcon,
  DashboardSquare01Icon,
  DatabaseIcon,
  Delete02Icon,
  DoorIcon,
  Download04Icon,
  DragDropVerticalIcon,
  Edit02Icon,
  Facebook01Icon,
  BluetoothIcon,
  CouponPercentIcon,
  FavouriteIcon,
  FavouriteSquareIcon,
  File01Icon,
  FileUploadIcon,
  FilterHorizontalIcon,
  FilterIcon,
  FlashIcon,
  Folder01Icon,
  FunnelIcon,
  GiftIcon,
  Globe02Icon,
  GridIcon,
  HelpCircleIcon,
  Home01Icon,
  Idea01Icon,
  Image01Icon,
  ImageAdd01Icon,
  ImageUpload01Icon,
  InboxIcon,
  InformationCircleIcon,
  InstagramIcon,
  KanbanIcon,
  Key01Icon,
  LaptopIcon,
  Layers01Icon,
  LayoutThreeColumnIcon,
  Link01Icon,
  LinkSquare02Icon,
  Loading03Icon,
  Location01Icon,
  Logout01Icon,
  MagicWand01Icon,
  Mail01Icon,
  MailAdd01Icon,
  MailOpen01Icon,
  MailReply01Icon,
  MailReplyAll01Icon,
  MailSend01Icon,
  MailValidation01Icon,
  Maximize01Icon,
  Megaphone01Icon,
  Menu01Icon,
  Menu02Icon,
  Message01Icon,
  MessageAdd01Icon,
  MessageBlockedIcon,
  Mic01Icon,
  Minimize01Icon,
  MinusSignIcon,
  Moon02Icon,
  MoreHorizontalIcon,
  MoreVerticalIcon,
  Mortarboard01Icon,
  Note01Icon,
  Notification01Icon,
  Notification03Icon,
  NotificationOff01Icon,
  PackageIcon,
  PaintBoardIcon,
  PencilEdit01Icon,
  PencilEdit02Icon,
  PlayIcon,
  PlugSocketIcon,
  Presentation01Icon,
  Pulse01Icon,
  RadioIcon,
  RefreshIcon,
  RepeatIcon,
  Restaurant01Icon,
  RulerIcon,
  Scissor01Icon,
  Search01Icon,
  SecurityCheckIcon,
  SecurityWarningIcon,
  SentIcon,
  Settings01Icon,
  Settings02Icon,
  Share01Icon,
  Share08Icon,
  ShoppingBag01Icon,
  SidebarLeftIcon,
  SmartPhone01Icon,
  Sofa01Icon,
  SparklesIcon,
  SquareLock02Icon,
  StampIcon,
  StarIcon,
  Store01Icon,
  Sun03Icon,
  SunCloud02Icon,
  Tag01Icon,
  Target02Icon,
  TestTube01Icon,
  Tick02Icon,
  TickDouble02Icon,
  Undo02Icon,
  Unlink01Icon,
  UserAdd01Icon,
  UserCheck01Icon,
  UserGroupIcon,
  UserIcon,
  UserRemove01Icon,
  UserSearch01Icon,
  Video01Icon,
  ViewIcon,
  ViewOffIcon,
  Wallet01Icon,
  Wifi01Icon,
  WifiOff01Icon,
  WorkflowSquare01Icon,
  Wrench01Icon,
  BodyPartMuscleIcon,
  Dumbbell01Icon,
  Flower01Icon,
  HairDryerIcon,
  Leaf01Icon,
  PaintBrush01Icon,

  Yoga01Icon,
  Linkedin01Icon,
  TiktokIcon,
  YoutubeIcon,
  DeliveryTruck01Icon,
  PauseIcon,
  Invoice01Icon,
  Motorbike01Icon,
  CashIcon,
  PrinterIcon,
  ChefHatIcon,
} from '@hugeicons/core-free-icons';

export * from 'lucide-react';
export type { LucideIcon as Icono, LucideProps as PropsIcono } from 'lucide-react';

/** El trazo de toda la app: 1,6 (Lucide venía en 2 y lo bajábamos a 1,75). */
const TRAZO = 1.6;

/**
 * Un ícono de Hugeicons con la forma de uno de Lucide (mismas props). El
 * trazo por defecto (o el 2 de Lucide) queda en 1,6; los que pedían otro
 * grosor a mano (2,5 para una tilde, por ejemplo) se ajustan en proporción.
 */
function crear(icono: IconSvgElement, nombre: string): LucideIcon {
  const Componente = forwardRef<SVGSVGElement, LucideProps>(function Icono({ size = 24, strokeWidth, absoluteStrokeWidth, color, ...props }, ref) {
    const pedido = strokeWidth === undefined ? undefined : Number(strokeWidth);
    const trazo = pedido === undefined || pedido === 2 ? TRAZO : Math.round(pedido * (TRAZO / 1.75) * 100) / 100;
    return <HugeiconsIcon ref={ref} icon={icono} size={size} strokeWidth={trazo} absoluteStrokeWidth={absoluteStrokeWidth} color={color ?? 'currentColor'} data-icono={nombre} {...props} />;
  });
  Componente.displayName = nombre;
  return Componente as unknown as LucideIcon;
}

export const Activity = crear(Activity01Icon, 'Activity');
export const AlertCircle = crear(AlertCircleIcon, 'AlertCircle');
export const AlertTriangle = crear(Alert02Icon, 'AlertTriangle');
export const Archive = crear(Archive02Icon, 'Archive');
export const ArchiveRestore = crear(ArchiveRestoreIcon, 'ArchiveRestore');
export const Armchair = crear(Sofa01Icon, 'Armchair');
export const ArrowDownRight = crear(ArrowDownRight01Icon, 'ArrowDownRight');
export const ArrowLeft = crear(ArrowLeft02Icon, 'ArrowLeft');
export const ArrowRight = crear(ArrowRight02Icon, 'ArrowRight');
export const ArrowRightLeft = crear(ArrowDataTransferHorizontalIcon, 'ArrowRightLeft');
export const ArrowUp = crear(ArrowUp02Icon, 'ArrowUp');
export const ArrowUpRight = crear(ArrowUpRight01Icon, 'ArrowUpRight');
export const AtSign = crear(AtIcon, 'AtSign');
export const BarChart3 = crear(ChartColumnIcon, 'BarChart3');
export const BatteryFull = crear(BatteryFullIcon, 'BatteryFull');
export const BedDouble = crear(BedDoubleIcon, 'BedDouble');
export const Bell = crear(Notification01Icon, 'Bell');
export const BellOff = crear(NotificationOff01Icon, 'BellOff');
export const BellRing = crear(Notification03Icon, 'BellRing');
export const BookOpen = crear(Book02Icon, 'BookOpen');
export const Bot = crear(AiChat02Icon, 'Bot');
export const Building2 = crear(Building03Icon, 'Building2');
export const Calendar = crear(Calendar03Icon, 'Calendar');
export const CalendarCheck = crear(CalendarCheckOut01Icon, 'CalendarCheck');
export const CalendarClock = crear(CalendarCheckIn01Icon, 'CalendarClock');
export const CalendarDays = crear(Calendar03Icon, 'CalendarDays');
export const CalendarOff = crear(CalendarBlockIcon, 'CalendarOff');
export const CalendarPlus = crear(CalendarAdd01Icon, 'CalendarPlus');
export const CalendarRange = crear(Calendar02Icon, 'CalendarRange');
export const CalendarX2 = crear(CalendarRemove01Icon, 'CalendarX2');
export const Camera = crear(Camera01Icon, 'Camera');
export const ChartColumn = crear(ChartColumnIcon, 'ChartColumn');
export const Check = crear(Tick02Icon, 'Check');
export const CheckCheck = crear(TickDouble02Icon, 'CheckCheck');
export const CheckCircle2 = crear(CheckmarkCircle02Icon, 'CheckCircle2');
export const CheckSquare = crear(CheckmarkSquare02Icon, 'CheckSquare');
export const ChevronDown = crear(ArrowDown01Icon, 'ChevronDown');
export const ChevronLeft = crear(ArrowLeft01Icon, 'ChevronLeft');
export const ChevronRight = crear(ArrowRight01Icon, 'ChevronRight');
export const ChevronUp = crear(ArrowUp01Icon, 'ChevronUp');
export const Circle = crear(CircleIcon, 'Circle');
export const CircleCheck = crear(CheckmarkCircle02Icon, 'CircleCheck');
export const CircleHelp = crear(HelpCircleIcon, 'CircleHelp');
export const Clock = crear(Clock01Icon, 'Clock');
export const Cloud = crear(CloudIcon, 'Cloud');
export const CloudFog = crear(CloudFogIcon, 'CloudFog');
export const CloudLightning = crear(CloudAngledRainZapIcon, 'CloudLightning');
export const CloudRain = crear(CloudAngledRainIcon, 'CloudRain');
export const CloudSnow = crear(CloudSnowIcon, 'CloudSnow');
export const CloudSun = crear(SunCloud02Icon, 'CloudSun');
export const Columns3 = crear(LayoutThreeColumnIcon, 'Columns3');
export const Compass = crear(Compass01Icon, 'Compass');
export const Copy = crear(Copy01Icon, 'Copy');
export const CreditCard = crear(CreditCardIcon, 'CreditCard');
export const Crown = crear(CrownIcon, 'Crown');
export const DoorOpen = crear(DoorIcon, 'DoorOpen');
export const Download = crear(Download04Icon, 'Download');
export const EllipsisVertical = crear(MoreVerticalIcon, 'EllipsisVertical');
export const ExternalLink = crear(LinkSquare02Icon, 'ExternalLink');
export const Eye = crear(ViewIcon, 'Eye');
export const EyeOff = crear(ViewOffIcon, 'EyeOff');
export const Facebook = crear(Facebook01Icon, 'Facebook');
export const FileText = crear(File01Icon, 'FileText');
export const FileUp = crear(FileUploadIcon, 'FileUp');
export const FlaskConical = crear(TestTube01Icon, 'FlaskConical');
export const FolderKanban = crear(Folder01Icon, 'FolderKanban');
export const Forward = crear(MailSend01Icon, 'Forward');
export const Funnel = crear(FunnelIcon, 'Funnel');
export const Gift = crear(GiftIcon, 'Gift');
export const Globe = crear(Globe02Icon, 'Globe');
export const GraduationCap = crear(Mortarboard01Icon, 'GraduationCap');
export const Grid3x3 = crear(GridIcon, 'Grid3x3');
export const GripVertical = crear(DragDropVerticalIcon, 'GripVertical');
export const HeartPulse = crear(Pulse01Icon, 'HeartPulse');
export const History = crear(Clock04Icon, 'History');
export const Home = crear(Home01Icon, 'Home');
export const House = crear(Home01Icon, 'House');
export const ImageIcon = crear(Image01Icon, 'ImageIcon');
export const ImagePlus = crear(ImageAdd01Icon, 'ImagePlus');
export const ImageUp = crear(ImageUpload01Icon, 'ImageUp');
export const Inbox = crear(InboxIcon, 'Inbox');
export const Info = crear(InformationCircleIcon, 'Info');
export const Instagram = crear(InstagramIcon, 'Instagram');
// CV-161: las redes de la empresa
export const Linkedin = crear(Linkedin01Icon, 'Linkedin');
export const Tiktok = crear(TiktokIcon, 'Tiktok');
export const Youtube = crear(YoutubeIcon, 'Youtube');
export const Kanban = crear(KanbanIcon, 'Kanban');
export const KeyRound = crear(Key01Icon, 'KeyRound');
export const Laptop = crear(LaptopIcon, 'Laptop');
export const Layers = crear(Layers01Icon, 'Layers');
export const LayoutGrid = crear(DashboardSquare01Icon, 'LayoutGrid');
export const LifeBuoy = crear(CustomerSupportIcon, 'LifeBuoy');
export const Lightbulb = crear(Idea01Icon, 'Lightbulb');
export const Link2 = crear(Link01Icon, 'Link2');
export const Link2Off = crear(Unlink01Icon, 'Link2Off');
export const List = crear(Menu02Icon, 'List');
export const ListChecks = crear(CheckListIcon, 'ListChecks');
export const ListFilter = crear(FilterIcon, 'ListFilter');
export const Loader2 = crear(Loading03Icon, 'Loader2');
export const Lock = crear(SquareLock02Icon, 'Lock');
export const LogOut = crear(Logout01Icon, 'LogOut');
export const Mail = crear(Mail01Icon, 'Mail');
export const MailCheck = crear(MailValidation01Icon, 'MailCheck');
export const MailOpen = crear(MailOpen01Icon, 'MailOpen');
export const MailPlus = crear(MailAdd01Icon, 'MailPlus');
export const MapPin = crear(Location01Icon, 'MapPin');
export const Maximize = crear(Maximize01Icon, 'Maximize');
export const Megaphone = crear(Megaphone01Icon, 'Megaphone');
export const Menu = crear(Menu01Icon, 'Menu');
export const MessageCircle = crear(BubbleChatIcon, 'MessageCircle');
export const MessageCircleMore = crear(BubbleChatIcon, 'MessageCircleMore');
export const MessageCircleOff = crear(MessageBlockedIcon, 'MessageCircleOff');
export const MessageSquare = crear(Message01Icon, 'MessageSquare');
export const MessageSquareHeart = crear(FavouriteSquareIcon, 'MessageSquareHeart');
export const Heart = crear(FavouriteIcon, 'Heart');
export const TicketPercent = crear(CouponPercentIcon, 'TicketPercent');
export const Bluetooth = crear(BluetoothIcon, 'Bluetooth');
export const MessageSquarePlus = crear(MessageAdd01Icon, 'MessageSquarePlus');
export const MessagesSquare = crear(Chatting01Icon, 'MessagesSquare');
export const Mic = crear(Mic01Icon, 'Mic');
export const Minimize = crear(Minimize01Icon, 'Minimize');
export const Minus = crear(MinusSignIcon, 'Minus');
export const Monitor = crear(ComputerIcon, 'Monitor');
export const Moon = crear(Moon02Icon, 'Moon');
export const MoreHorizontal = crear(MoreHorizontalIcon, 'MoreHorizontal');
export const MoreVertical = crear(MoreVerticalIcon, 'MoreVertical');
export const Package = crear(PackageIcon, 'Package');
export const Palette = crear(PaintBoardIcon, 'Palette');
export const Paperclip = crear(Attachment01Icon, 'Paperclip');
export const PenLine = crear(PencilEdit01Icon, 'PenLine');
export const PenSquare = crear(Edit02Icon, 'PenSquare');
export const Pencil = crear(PencilEdit02Icon, 'Pencil');
export const Phone = crear(Call02Icon, 'Phone');
export const Play = crear(PlayIcon, 'Play');
export const Plus = crear(Add01Icon, 'Plus');
export const Presentation = crear(Presentation01Icon, 'Presentation');
export const Radio = crear(RadioIcon, 'Radio');
export const RefreshCw = crear(RefreshIcon, 'RefreshCw');
export const Repeat = crear(RepeatIcon, 'Repeat');
export const Reply = crear(MailReply01Icon, 'Reply');
export const ReplyAll = crear(MailReplyAll01Icon, 'ReplyAll');
export const RotateCcw = crear(ArrowTurnBackwardIcon, 'RotateCcw');
export const RotateCw = crear(ArrowTurnForwardIcon, 'RotateCw');
export const Ruler = crear(RulerIcon, 'Ruler');
export const Scissors = crear(Scissor01Icon, 'Scissors');
export const Search = crear(Search01Icon, 'Search');
export const PanelLeft = crear(SidebarLeftIcon, 'PanelLeft');
export const Send = crear(SentIcon, 'Send');
export const SendHorizontal = crear(SentIcon, 'SendHorizontal');
export const Server = crear(DatabaseIcon, 'Server');
export const Settings = crear(Settings01Icon, 'Settings');
export const Settings2 = crear(Settings02Icon, 'Settings2');
export const Share = crear(Share01Icon, 'Share');
export const Share2 = crear(Share08Icon, 'Share2');
export const ShieldAlert = crear(SecurityWarningIcon, 'ShieldAlert');
export const ShieldCheck = crear(SecurityCheckIcon, 'ShieldCheck');
export const ShoppingBag = crear(ShoppingBag01Icon, 'ShoppingBag');
export const SlidersHorizontal = crear(FilterHorizontalIcon, 'SlidersHorizontal');
export const Smartphone = crear(SmartPhone01Icon, 'Smartphone');
export const Sparkles = crear(SparklesIcon, 'Sparkles');
// Tanda 2 (10/10): para las tarjetas de servicios de la página pública
export const Dumbbell = crear(Dumbbell01Icon, 'Dumbbell');
export const Flower2 = crear(Flower01Icon, 'Flower2');
export const Leaf = crear(Leaf01Icon, 'Leaf');
export const Paintbrush = crear(PaintBrush01Icon, 'Paintbrush');
export const PersonStanding = crear(Yoga01Icon, 'PersonStanding');
export const BicepsFlexed = crear(BodyPartMuscleIcon, 'BicepsFlexed');
export const Wind = crear(HairDryerIcon, 'Wind');
export const SquareCheck = crear(CheckmarkSquare02Icon, 'SquareCheck');
export const SquarePlus = crear(AddSquareIcon, 'SquarePlus');
export const Stamp = crear(StampIcon, 'Stamp');
export const Star = crear(StarIcon, 'Star');
export const StickyNote = crear(Note01Icon, 'StickyNote');
export const Store = crear(Store01Icon, 'Store');
export const Sun = crear(Sun03Icon, 'Sun');
export const Tag = crear(Tag01Icon, 'Tag');
export const Target = crear(Target02Icon, 'Target');
export const Trash2 = crear(Delete02Icon, 'Trash2');
export const TriangleAlert = crear(Alert02Icon, 'TriangleAlert');
export const Trophy = crear(Award01Icon, 'Trophy');
export const Undo2 = crear(Undo02Icon, 'Undo2');
export const Unplug = crear(PlugSocketIcon, 'Unplug');
export const User = crear(UserIcon, 'User');
export const UserCheck = crear(UserCheck01Icon, 'UserCheck');
export const UserMinus = crear(UserRemove01Icon, 'UserMinus');
export const UserPlus = crear(UserAdd01Icon, 'UserPlus');
export const UserRound = crear(UserIcon, 'UserRound');
export const UserRoundSearch = crear(UserSearch01Icon, 'UserRoundSearch');
export const UserX = crear(UserRemove01Icon, 'UserX');
export const Users = crear(UserGroupIcon, 'Users');
export const UtensilsCrossed = crear(Restaurant01Icon, 'UtensilsCrossed');
export const Video = crear(Video01Icon, 'Video');
export const Wallet = crear(Wallet01Icon, 'Wallet');
// CV-170 (Pedidos)
export const Truck = crear(DeliveryTruck01Icon, 'Truck');
export const Pause = crear(PauseIcon, 'Pause');
export const Receipt = crear(Invoice01Icon, 'Receipt');
export const Bike = crear(Motorbike01Icon, 'Bike');
export const Banknote = crear(CashIcon, 'Banknote');
export const Printer = crear(PrinterIcon, 'Printer');
export const ChefHat = crear(ChefHatIcon, 'ChefHat');
export const Wand2 = crear(MagicWand01Icon, 'Wand2');
export const Wifi = crear(Wifi01Icon, 'Wifi');
export const WifiOff = crear(WifiOff01Icon, 'WifiOff');
export const Workflow = crear(WorkflowSquare01Icon, 'Workflow');
export const Wrench = crear(Wrench01Icon, 'Wrench');
export const X = crear(Cancel01Icon, 'X');
export const XCircle = crear(CancelCircleIcon, 'XCircle');
export const Zap = crear(FlashIcon, 'Zap');
